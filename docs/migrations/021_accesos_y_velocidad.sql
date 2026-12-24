-- Migración 021: panel de «Accesos» y consultas más rápidas.
-- Ejecutar después de 013, 015 y 017 (en producción ya están). No depende de 014, 019 ni 020.
-- No borra ni cambia ningún dato. Se puede correr más de una vez.
--
-- Por qué: al 23/12/2026 solo 33 de 114 alumnos con cuenta habían entrado alguna vez a la app
-- y nadie en la academia podía verlo. Además, el servidor revisaba los permisos fila por fila.
--
-- Qué hace:
--   1. Tabla access_invites: a quién se le mandó su acceso por WhatsApp, cuándo y cuántas veces.
--      Nunca guarda la contraseña.
--   2. RPC access_overview()            -> solo administración: quién tiene cuenta, quién ya
--                                          entró, última vez y última invitación.
--   3. RPC log_access_invite(perfil)    -> solo administración: anota una invitación.
--   4. Índices que faltaban en llaves que se consultan en cada carga.
--   5. Políticas RLS: mismas reglas, pero «¿quién es?» se resuelve una vez por consulta en
--      lugar de una vez por fila. No cambia quién ve qué.
--   6. class_roster: mismo resultado, calculado por conjuntos en lugar de alumno por alumno.

begin;

-- 1. Invitaciones -----------------------------------------------------------------------
create table if not exists public.access_invites (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  first_invited_at timestamptz not null default now(),
  last_invited_at timestamptz not null default now(),
  invite_count integer not null default 1 check (invite_count > 0),
  invited_by uuid references public.profiles(id) on delete set null
);

comment on table public.access_invites is
  'Accesos enviados por WhatsApp desde la app. Solo se lee y escribe por RPC; no guarda contraseñas.';

-- Con RLS activo y sin políticas, nadie entra directo a la tabla.
alter table public.access_invites enable row level security;
revoke all on public.access_invites from anon, authenticated;

-- 2. Quién ha entrado ---------------------------------------------------------------------
create or replace function public.access_overview()
returns table (
  profile_id uuid,
  role text,
  card_number text,
  has_login boolean,
  login_phone text,
  last_sign_in_at timestamptz,
  own_password boolean,
  last_seen_at timestamptz,
  last_invited_at timestamptz,
  invite_count integer
)
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo administración ve los accesos.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.role::text,
    cd.card_number,
    u.id is not null,
    -- El teléfono con el que entra puede no ser el de su ficha (cuentas creadas con otro número).
    substring(u.email from '^502([0-9]{8})@'),
    u.last_sign_in_at,
    coalesce(u.raw_user_meta_data ? 'password_changed_at', false),
    greatest(ev.last_at, u.last_sign_in_at),
    i.last_invited_at,
    coalesce(i.invite_count, 0)
  from public.profiles p
  left join auth.users u on u.id = p.user_id
  left join lateral (
    select k.card_number from public.cards k
    where k.student_id = p.id and k.is_active is not false
    order by k.card_number limit 1
  ) cd on true
  left join lateral (
    select max(e.occurred_at) as last_at from public.app_events e where e.profile_id = p.id
  ) ev on true
  left join public.access_invites i on i.profile_id = p.id
  -- Un alumno con el carné suspendido no cuenta: ya no es alumno activo.
  where p.role <> 'student' or cd.card_number is not null
  order by p.first_name, p.last_name, p.id;
end;
$$;

revoke all on function public.access_overview() from public, anon;
grant execute on function public.access_overview() to authenticated;

-- 3. Anotar una invitación ------------------------------------------------------------------
create or replace function public.log_access_invite(p_profile_id uuid)
returns table (last_invited_at timestamptz, invite_count integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo administración envía accesos.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_profile_id) then
    raise exception 'No se encontró el perfil.' using errcode = 'P0002';
  end if;

  return query
  insert into public.access_invites as i (profile_id, invited_by)
  values (p_profile_id, public.current_profile_id())
  on conflict (profile_id) do update
    set last_invited_at = now(),
        invite_count = i.invite_count + 1,
        invited_by = excluded.invited_by
  returning i.last_invited_at, i.invite_count;
end;
$$;

revoke all on function public.log_access_invite(uuid) from public, anon;
grant execute on function public.log_access_invite(uuid) to authenticated;

-- 4. Índices --------------------------------------------------------------------------------
create index if not exists idx_profiles_user_id on public.profiles (user_id);
create index if not exists idx_profiles_guardian_id on public.profiles (guardian_id) where guardian_id is not null;
create index if not exists idx_classes_teacher_id on public.classes (teacher_id);
create index if not exists idx_enrollments_class_id on public.enrollments (class_id);
create index if not exists idx_attendances_student_id on public.attendances (student_id);
create index if not exists idx_payments_membership_id on public.payments (membership_id);

-- 5. Políticas: «¿quién es?» una vez por consulta ----------------------------------------------
-- Toma cada política tal como está en esta base y solo envuelve is_admin(), is_teacher(),
-- current_profile_id() y auth.uid() en (select …). Son funciones estables y sin argumentos:
-- la regla queda idéntica. Lo que ya está envuelto no se toca.
do $$
declare
  pol record;
  v_qual text;
  v_check text;
  v_pattern constant text := '(?<!SELECT )\m((?:is_admin|is_teacher|current_profile_id)\(\)|auth\.uid\(\))';
begin
  perform set_config('search_path', 'public, pg_temp', true);
  for pol in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
  loop
    v_qual := regexp_replace(pol.qual, v_pattern, '(SELECT \1)', 'g');
    v_check := regexp_replace(pol.with_check, v_pattern, '(SELECT \1)', 'g');
    if v_qual is distinct from pol.qual or v_check is distinct from pol.with_check then
      execute format('alter policy %I on %I.%I%s%s',
        pol.policyname, pol.schemaname, pol.tablename,
        case when v_qual is not null then format(' using (%s)', v_qual) else '' end,
        case when v_check is not null then format(' with check (%s)', v_check) else '' end);
    end if;
  end loop;
end;
$$;

-- 6. Lista de cada clase, por conjuntos ----------------------------------------------------------
-- Mismas columnas, mismas filas y mismo orden que la versión de la 015. La regla de quién puede
-- ir a una clase es la de student_can_attend (013): si cambia una, cambia la otra.
create or replace function public.class_roster(p_class_id text default null)
returns table (
  class_id text,
  student_id uuid,
  card_number text,
  first_name text,
  last_name text,
  plan_name text,
  enrolled boolean,
  payment_status text
)
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Guatemala')::date;
  v_period text := to_char((now() at time zone 'America/Guatemala')::date, 'YYYY-MM');
  v_admin boolean := public.is_admin();
  v_profile uuid := public.current_profile_id();
begin
  if not (v_admin or public.is_teacher()) then
    raise exception 'Permiso denegado: solo maestros y administración ven las listas de clase.'
      using errcode = '42501';
  end if;

  return query
  with visible_classes as (
    select c.id
    from public.classes c
    where (p_class_id is null or c.id = p_class_id)
      and (v_admin or c.teacher_id = v_profile)
  ),
  students as materialized (
    select p.id, p.first_name, p.last_name, cd.card_number, lp.plan_name,
      exists (
        select 1 from public.enrollments e where e.student_id = p.id and e.status = 'active'
      ) as has_enrollment
    from public.profiles p
    join lateral (
      select k.card_number from public.cards k
      where k.student_id = p.id and k.is_active is not false
      order by k.card_number
      limit 1
    ) cd on true
    left join lateral (
      select m.plan_name from public.memberships m
      where m.student_id = p.id and m.status <> 'cancelled'
      order by m.start_date desc, m.created_at desc
      limit 1
    ) lp on true
    where p.role = 'student'
  ),
  attends as (
    -- Inscritos en la clase…
    select e.class_id, e.student_id
    from public.enrollments e
    join visible_classes v on v.id = e.class_id
    where e.status = 'active'
    union
    -- …y aquellos a quienes su plan se la cubre.
    select ppc.class_id, s.id
    from students s
    join public.pass_plans pp on lower(pp.plan_name) = lower(trim(s.plan_name))
    join public.pass_plan_classes ppc on ppc.plan_name = pp.plan_name
    join visible_classes v on v.id = ppc.class_id
    where pp.max_tracks is null or not s.has_enrollment
  )
  select a.class_id, s.id, s.card_number, s.first_name, s.last_name, s.plan_name,
    exists (
      select 1 from public.enrollments e
      where e.student_id = s.id and e.class_id = a.class_id and e.status = 'active'
    ),
    case
      when pd.total > 0 and (cm.id is null or pd.total >= coalesce(cm.price, 0)) then 'al_dia'
      when cm.id is null then 'sin_cobro'
      when cm.due_date is not null and cm.due_date < v_today then 'en_mora'
      else 'pendiente'
    end
  from attends a
  join students s on s.id = a.student_id
  left join lateral (
    select m.id, m.due_date, m.price from public.memberships m
    where m.student_id = s.id and m.status <> 'cancelled'
      and (m.period = v_period or (m.period is null and to_char(m.start_date, 'YYYY-MM') = v_period))
    order by m.created_at desc
    limit 1
  ) cm on true
  left join lateral (
    select coalesce(sum(pay.amount), 0) as total from public.payments pay
    where pay.student_id = s.id and pay.period = v_period and pay.concept = 'mensualidad'
  ) pd on true
  order by a.class_id, s.first_name, s.last_name, s.id;
end;
$$;

revoke all on function public.class_roster(text) from public, anon;
grant execute on function public.class_roster(text) to authenticated;

commit;

-- Para revisar después de correrla (solo lectura): cuántos han entrado, por rol.
-- select p.role, count(*) as cuentas, count(u.last_sign_in_at) as ya_entraron
-- from public.profiles p join auth.users u on u.id = p.user_id group by p.role;

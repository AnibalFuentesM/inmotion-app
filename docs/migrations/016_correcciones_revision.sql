-- Migración 016: correcciones de la revisión de noviembre de 2026.
-- Ejecutar después de 013 y 015. Se puede correr más de una vez.
--
-- Reemplaza a 014_correcciones_revision.sql (rama fix/revision-exhaustiva), que NO debe
-- ejecutarse. No tiene relación con 014_autorizacion_camara.sql ni cambia sus objetos.
--
-- 1. create_student_transactional: fechas y período en hora de Guatemala. Vence el día 5
--    o el día de la inscripción, lo que sea más tarde (decidido por Mariano el 30/11/2026:
--    nadie queda en mora al inscribirse). «Abrir cobros» no cambia esa fecha, porque solo
--    completa las vacías. Parte de la versión de 010.
-- 2. protect_profile_role: el alumno no puede cambiar consent_signed_at. Parte de 009.
-- 3. get_or_create_session: copia exacta de 013. Si se ejecutó la 014 de la revisión,
--    recupera el permiso de las clases sin maestro y las validaciones de fecha.
-- 4. memberships: una sola mensualidad no cancelada por alumno y período. Las canceladas
--    no cuentan, para que la 015 y «Abrir cobros» puedan crear otra.
--
-- Si ya hay mensualidades no canceladas repetidas, se detiene y no aplica ningún cambio.
-- Para revisarlas antes (solo lectura):
-- select student_id, period, count(*) from public.memberships
-- where period is not null and status <> 'cancelled'
-- group by student_id, period having count(*) > 1;

begin;

-- 1. Alumno nuevo -------------------------------------------------------------------
create or replace function public.create_student_transactional(
  p_card_number text,
  p_first_name text,
  p_last_name text,
  p_phone text default null,
  p_level text default null,
  p_notes text default null,
  p_plan_name text default null,
  p_plan_price numeric default null
)
returns table (
  profile_id uuid,
  card_id uuid,
  card_number text,
  membership_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile_id uuid;
  v_card_id uuid;
  v_membership_id uuid := null;
  v_current_period text;
  v_today date := (now() at time zone 'America/Guatemala')::date;
begin
  -- 1. Exigir rol de administración
  if auth.uid() is null then
    raise exception 'No autenticado: se requiere inicio de sesión.' using errcode = '28000';
  end if;
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo administración puede registrar nuevos alumnos.' using errcode = '42501';
  end if;

  -- 2. Validar carné no duplicado
  if exists (select 1 from public.cards c where c.card_number = p_card_number) then
    raise exception 'El número de carné % ya está asignado.', p_card_number using errcode = '23505';
  end if;

  -- 3. Crear Perfil
  insert into public.profiles (role, first_name, last_name, phone, level, notes)
  values ('student'::public.user_role, p_first_name, coalesce(p_last_name, ''), p_phone, p_level, p_notes)
  returning id into v_profile_id;

  -- 4. Crear Carné estático permanente
  insert into public.cards (student_id, card_number, qr_code, is_active)
  values (v_profile_id, p_card_number, p_card_number, true)
  returning id into v_card_id;

  -- 5. Crear Membresía inicial con precio y período explícitos si se especificó plan
  if p_plan_name is not null then
    if p_plan_price is null or p_plan_price <= 0 then
      raise exception 'El precio del plan debe ser explícito y mayor que cero.' using errcode = '22003';
    end if;

    v_current_period := to_char(v_today, 'YYYY-MM');

    insert into public.memberships (student_id, plan_name, price, status, start_date, end_date, period, due_date)
    values (
      v_profile_id,
      p_plan_name,
      p_plan_price,
      'past_due'::public.membership_status,
      v_today,
      (v_today + interval '1 month')::date,
      v_current_period,
      -- Quien entra después del día 5 vence el día en que se inscribe, no antes.
      greatest(to_date(v_current_period || '-05', 'YYYY-MM-DD'), v_today)
    )
    returning id into v_membership_id;
  end if;

  return query select v_profile_id, v_card_id, p_card_number, v_membership_id;
end;
$$;

revoke all on function public.create_student_transactional(text, text, text, text, text, text, text, numeric) from public, anon;
grant execute on function public.create_student_transactional(text, text, text, text, text, text, text, numeric) to authenticated;

-- 2. Candado de campos del perfil ---------------------------------------------------
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() and not public.is_trusted_backend() then
    if new.role is distinct from old.role then
      raise exception 'Permiso denegado: no se puede alterar el rol de usuario.';
    end if;
    if new.user_id is distinct from old.user_id then
      raise exception 'Permiso denegado: no se puede reasignar el usuario vinculado.';
    end if;
    if new.guardian_id is distinct from old.guardian_id then
      raise exception 'Permiso denegado: no se puede modificar el tutor vinculado.';
    end if;
    if new.first_name is distinct from old.first_name
      or new.last_name is distinct from old.last_name
      or new.phone is distinct from old.phone
      or new.level is distinct from old.level
      or new.notes is distinct from old.notes then
      raise exception 'Permiso denegado: nombre, teléfono, nivel y notas los cambia administración.';
    end if;
    if new.consent_signed_at is distinct from old.consent_signed_at then
      raise exception 'Permiso denegado: la fecha de consentimiento solo la cambia administración.';
    end if;
    if new.email is distinct from old.email
      or new.birth_date is distinct from old.birth_date
      or new.emergency_contact_name is distinct from old.emergency_contact_name
      or new.emergency_contact_phone is distinct from old.emergency_contact_phone then
      new.contact_updated_at = now();
    end if;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

-- 3. Abrir la lista de una clase (igual que en 013) ---------------------------------
create or replace function public.get_or_create_session(
  p_class_id text,
  p_session_date date default ((now() at time zone 'America/Guatemala')::date)
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_class record;
  v_session_id uuid;
  v_dow smallint;
  v_today date := (now() at time zone 'America/Guatemala')::date;
begin
  if auth.uid() is null then
    raise exception 'No autenticado: se requiere sesión iniciada para abrir sesiones de clase.'
      using errcode = '28000';
  end if;

  select id, teacher_id, weekday into v_class
  from public.classes
  where id = p_class_id;

  if v_class.id is null then
    raise exception 'Clase no encontrada: %', p_class_id
      using errcode = 'P0002';
  end if;

  -- coalesce: una clase sin maestro (teacher_id null) no la puede abrir ningún maestro.
  if not (public.is_admin() or coalesce(v_class.teacher_id = public.current_profile_id(), false)) then
    raise exception 'Permiso denegado: solo el maestro asignado o administración pueden abrir sesiones de esta clase.'
      using errcode = '42501';
  end if;

  if p_session_date is null then
    raise exception 'Falta la fecha de la clase.' using errcode = '22023';
  end if;

  v_dow := extract(dow from p_session_date)::smallint;
  if v_class.weekday <> v_dow then
    raise exception 'Esta clase no se da el %: revisa la fecha.', to_char(p_session_date, 'DD/MM/YYYY')
      using errcode = '22023';
  end if;

  if p_session_date > v_today then
    raise exception 'Todavía no se puede pasar lista de la clase del %.', to_char(p_session_date, 'DD/MM/YYYY')
      using errcode = '22023';
  end if;

  if not public.is_admin() and p_session_date < v_today - 14 then
    raise exception 'Solo puedes corregir listas de las últimas dos semanas. Pide a administración que corrija esa fecha.'
      using errcode = '22023';
  end if;

  insert into public.class_sessions (class_id, session_date, opened_by)
  values (p_class_id, p_session_date, public.current_profile_id())
  on conflict (class_id, session_date) do update
    set opened_at = class_sessions.opened_at
  returning id into v_session_id;

  if exists (select 1 from public.class_sessions where id = v_session_id and closed_at is not null) then
    raise exception 'La sesión de clase para la fecha % ya está cerrada.', p_session_date using errcode = '22000';
  end if;

  return v_session_id;
end;
$$;

revoke all on function public.get_or_create_session(text, date) from public, anon;
grant execute on function public.get_or_create_session(text, date) to authenticated;

-- 4. Una mensualidad no cancelada por alumno y mes ----------------------------------
-- Evita que entren mensualidades nuevas entre la revisión y la creación del índice.
lock table public.memberships in share row exclusive mode;

do $$
declare
  v_duplicates int;
begin
  select count(*) into v_duplicates
  from (
    select 1
    from public.memberships
    where period is not null and status <> 'cancelled'
    group by student_id, period
    having count(*) > 1
  ) d;

  if v_duplicates > 0 then
    raise exception 'Hay % casos de alumno y mes con mensualidades no canceladas repetidas. Revísalos antes de volver a correr la 016; no se aplicó ningún cambio.', v_duplicates
      using errcode = '23505';
  end if;
end;
$$;

-- La restricción de la 014 de la revisión también contaba las canceladas.
alter table public.memberships drop constraint if exists memberships_student_period_unique;

create unique index if not exists memberships_student_period_active_unique
  on public.memberships (student_id, period)
  where period is not null and status <> 'cancelled';

commit;

-- Que la API de Supabase recargue el esquema.
notify pgrst, 'reload schema';

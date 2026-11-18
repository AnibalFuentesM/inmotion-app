-- ==============================================================================
-- Migración 014: Correcciones de Revisión Exhaustiva (Noviembre 2026)
--
-- QUÉ HACE ESTA MIGRACIÓN:
-- 1. H3 y H7: Corrige create_student_transactional para calcular el período y las
--    fechas de la membresía inicial en el huso horario oficial de Guatemala
--    (America/Guatemala, UTC-6), evitando que a partir de las 18:00 se asigne el
--    mes siguiente. Además, asigna due_date al día 5 del período para que el estado
--    de mora funcione correctamente.
-- 2. H2: Ajusta get_or_create_session y proporciona record_attendance con valor por
--    defecto de p_session_date en hora de Guatemala ((current_timestamp at time zone
--    'America/Guatemala')::date) para evitar fallos por discrepancia de día (dow)
--    en clases nocturnas.
-- 3. H13: Actualiza el trigger protect_profile_role para impedir que un alumno
--    modifique consent_signed_at o card_number (solo permitido a administración o
--    backend de confianza).
-- 4. Restricción única en memberships (student_id, period): valida que no existan
--    duplicados y agrega la restricción de forma segura mediante un bloque DO.
--
-- INSTRUCCIONES:
-- Este script es completamente idempotente (create or replace, if not exists).
-- Se corre una sola vez en el SQL Editor del panel de Supabase.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. H3 & H7: create_student_transactional con zona horaria Guatemala y due_date
-- ------------------------------------------------------------------------------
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
  v_now_gt timestamp;
  v_due_date date;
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

  -- 5. Crear Membresía inicial con precio, período y fecha de corte (día 5) en hora de Guatemala
  if p_plan_name is not null then
    if p_plan_price is null or p_plan_price <= 0 then
      raise exception 'El precio del plan debe ser explícito y mayor que cero.' using errcode = '22003';
    end if;

    v_now_gt := now() at time zone 'America/Guatemala';
    v_current_period := to_char(v_now_gt, 'YYYY-MM');
    v_due_date := (v_current_period || '-05')::date;

    insert into public.memberships (student_id, plan_name, price, status, start_date, end_date, period, due_date)
    values (
      v_profile_id,
      p_plan_name,
      p_plan_price,
      'past_due'::public.membership_status,
      v_now_gt::date,
      (v_now_gt::date + interval '1 month')::date,
      v_current_period,
      v_due_date
    )
    returning id into v_membership_id;
  end if;

  return query select v_profile_id, v_card_id, p_card_number, v_membership_id;
end;
$$;

revoke all on function public.create_student_transactional(text, text, text, text, text, text, text, numeric) from public, anon;
grant execute on function public.create_student_transactional(text, text, text, text, text, text, text, numeric) to authenticated;

-- ------------------------------------------------------------------------------
-- 2. H2: get_or_create_session y record_attendance con default en hora de Guatemala
-- ------------------------------------------------------------------------------
create or replace function public.get_or_create_session(
  p_class_id text,
  p_session_date date default (current_timestamp at time zone 'America/Guatemala')::date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_class record;
  v_session_id uuid;
  v_dow smallint;
  v_effective_date date;
begin
  -- 1. Exigir sesión autenticada
  if auth.uid() is null then
    raise exception 'No autenticado: se requiere sesión iniciada para abrir sesiones de clase.'
      using errcode = '28000';
  end if;

  v_effective_date := coalesce(p_session_date, (current_timestamp at time zone 'America/Guatemala')::date);

  -- 2. Validar existencia de la clase
  select id, teacher_id, weekday into v_class
  from public.classes
  where id = p_class_id;

  if v_class.id is null then
    raise exception 'Clase no encontrada: %', p_class_id
      using errcode = 'P0002';
  end if;

  -- 3. Validar permisos: solo administración o el maestro asignado por teacher_id
  if not (public.is_admin() or v_class.teacher_id = public.current_profile_id()) then
    raise exception 'Permiso denegado: solo el maestro asignado o administración pueden abrir sesiones de esta clase.'
      using errcode = '42501';
  end if;

  -- 4. Validar fecha respecto al día de la semana de la clase (0=Domingo, 6=Sábado)
  v_dow := extract(dow from v_effective_date)::smallint;
  if v_class.weekday <> v_dow then
    raise exception 'Fecha no válida: la clase % está programada para el día % y se intentó abrir en día %.',
      p_class_id, v_class.weekday, v_dow
      using errcode = '22023';
  end if;

  -- 5. Insertar o recuperar atómicamente evitando errores de concurrencia
  insert into public.class_sessions (class_id, session_date, opened_by)
  values (p_class_id, v_effective_date, public.current_profile_id())
  on conflict (class_id, session_date) do update
    set opened_at = class_sessions.opened_at
  returning id into v_session_id;

  -- 6. Verificar que la sesión no esté cerrada
  if exists (select 1 from public.class_sessions where id = v_session_id and closed_at is not null) then
    raise exception 'La sesión de clase para la fecha % ya está cerrada.', v_effective_date using errcode = '22000';
  end if;

  return v_session_id;
end;
$$;

revoke all on function public.get_or_create_session(text, date) from public, anon;
grant execute on function public.get_or_create_session(text, date) to authenticated;

-- Wrapper para llamadas a record_attendance con zona horaria de Guatemala
create or replace function public.record_attendance(
  p_class_id text,
  p_student_id uuid,
  p_session_date date default (current_timestamp at time zone 'America/Guatemala')::date,
  p_present boolean default true,
  p_method text default 'qr_scan'
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.set_attendance(
    p_class_id,
    coalesce(p_session_date, (current_timestamp at time zone 'America/Guatemala')::date),
    p_student_id,
    p_present,
    p_method
  );
end;
$$;

revoke all on function public.record_attendance(text, uuid, date, boolean, text) from public, anon;
grant execute on function public.record_attendance(text, uuid, date, boolean, text) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. H13: protect_profile_role protegiendo consent_signed_at y card_number
-- ------------------------------------------------------------------------------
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
      raise exception 'Permiso denegado: la fecha de consentimiento informado solo la administra la academia.';
    end if;
    if (to_jsonb(new) ->> 'card_number') is distinct from (to_jsonb(old) ->> 'card_number') then
      raise exception 'Permiso denegado: el número de carné solo lo asigna administración.';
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

-- ------------------------------------------------------------------------------
-- 4. Restricción única segura en memberships (student_id, period)
-- ------------------------------------------------------------------------------
do $$
declare
  v_dup_count int;
  v_constraint_exists boolean;
begin
  -- 1. Verificar si la restricción ya existe
  select exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'memberships'
      and con.conname = 'memberships_student_period_unique'
  ) into v_constraint_exists;

  if v_constraint_exists then
    raise notice 'La restricción memberships_student_period_unique ya existe.';
    return;
  end if;

  -- 2. Verificar duplicados antes de crear la restricción
  select count(*) into v_dup_count
  from (
    select student_id, period
    from public.memberships
    where period is not null
    group by student_id, period
    having count(*) > 1
  ) dups;

  if v_dup_count > 0 then
    raise warning 'ATENCIÓN: Existen % pares (student_id, period) duplicados en memberships. Resuelve los duplicados antes de aplicar la restricción única.', v_dup_count;
  else
    alter table public.memberships
      add constraint memberships_student_period_unique unique (student_id, period);
    raise notice 'Restricción unique (student_id, period) agregada exitosamente a memberships.';
  end if;
end;
$$;

commit;

-- Que la API de Supabase recargue el esquema inmediatamente.
notify pgrst, 'reload schema';

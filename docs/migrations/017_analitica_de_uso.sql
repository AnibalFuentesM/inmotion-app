-- Migración 017: analítica de uso propia (eventos de la app y del catálogo de videos).
-- Ejecutar después de 016. Se puede correr más de una vez. No cambia ninguna tabla existente
-- salvo dos columnas nuevas en profiles (preferencias de privacidad).
--
-- Qué crea:
--   1. profiles.analytics_opt_out y profiles.analytics_notice_seen_at.
--   2. Tabla app_events (un renglón por evento). RLS: solo administración lee; nadie escribe
--      directo. Se escribe solo por la RPC log_events, que toma la persona, el rol y el nivel
--      de la sesión (auth.uid()), nunca del navegador.
--   3. RPC log_events(jsonb)              -> cualquier usuario con sesión, lotes de hasta 50.
--   4. RPC set_my_analytics_prefs(...)     -> cada quien: aviso visto y «no registrar mi uso».
--   5. RPC analytics_dashboard(...)        -> solo administración: todo el tablero en un jsonb.
--   6. RPC analytics_person(...)           -> solo administración: línea de tiempo de una persona.
--   7. RPC analytics_purge(...)            -> solo administración: borra eventos viejos.
--
-- Fechas: todo se agrupa en hora de Guatemala (America/Guatemala, UTC-6, sin horario de verano).

-- 1. Preferencias de privacidad en el perfil ----------------------------------------------
alter table public.profiles add column if not exists analytics_opt_out boolean not null default false;
alter table public.profiles add column if not exists analytics_notice_seen_at timestamptz;

-- 2. Tabla de eventos ----------------------------------------------------------------------
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  client_event_id uuid not null,                         -- lo genera el navegador; evita duplicados al reintentar
  occurred_at timestamptz not null,                      -- hora del evento en el dispositivo (acotada por log_events)
  received_at timestamptz not null default now(),
  profile_id uuid references public.profiles(id) on delete set null,
  role text,                                             -- profiles.role al momento del evento
  level text,                                            -- profiles.level al momento del evento
  view_role text,                                        -- portal que estaba viendo (admin puede abrir el de maestro)
  session_id uuid not null,
  device_id uuid,
  surface text not null check (surface in ('academia', 'catalogo')),
  event text not null check (event ~ '^[a-z][a-z0-9_]{1,47}$'),
  route text check (route is null or char_length(route) <= 60),
  props jsonb not null default '{}'::jsonb,
  device jsonb not null default '{}'::jsonb,
  app_version text check (app_version is null or char_length(app_version) <= 40)
);

create unique index if not exists app_events_client_event_id_key on public.app_events (client_event_id);
create index if not exists app_events_occurred_at_idx on public.app_events (occurred_at);
create index if not exists app_events_profile_occurred_idx on public.app_events (profile_id, occurred_at);
create index if not exists app_events_profile_received_idx on public.app_events (profile_id, received_at);
create index if not exists app_events_event_occurred_idx on public.app_events (event, occurred_at);
create index if not exists app_events_session_idx on public.app_events (session_id, occurred_at);

alter table public.app_events enable row level security;

drop policy if exists app_events_admin_read on public.app_events;
create policy app_events_admin_read on public.app_events
  for select using (public.is_admin());

-- Sin políticas de insert/update/delete: con RLS activo nadie escribe directo.
revoke insert, update, delete, truncate on public.app_events from anon, authenticated;
revoke all on public.app_events from anon;

-- 3. Registrar eventos ---------------------------------------------------------------------
-- p_events: arreglo de objetos
--   { id: uuid, at: iso8601, event: 'video_open', surface: 'catalogo', route: 'catalogo',
--     session_id: uuid, device_id: uuid, view_role: 'student', props: {...}, device: {...},
--     app_version: '2026-12-01' }
-- Devuelve cuántos eventos guardó. Si la persona pidió no registrar su uso, guarda 0.
create or replace function public.log_events(p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles%rowtype;
  v_event jsonb;
  v_at timestamptz;
  v_props jsonb;
  v_device jsonb;
  v_saved integer := 0;
  v_rows integer;
  v_staff_events constant text[] := array[
    'payment_registered', 'reconcile_registered', 'month_charges_opened', 'student_created',
    'staff_created', 'password_reset_by_admin', 'student_preview_started', 'analytics_viewed',
    'attendance_saved', 'song_reviewed', 'upload_panel_opened'
  ];
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para continuar.';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'Lote de eventos inválido.';
  end if;
  if jsonb_array_length(p_events) > 50 then
    raise exception 'Lote de eventos demasiado grande.';
  end if;

  select * into v_profile from public.profiles where user_id = auth.uid() limit 1;
  if not found or v_profile.analytics_opt_out then
    return 0;
  end if;

  -- Freno contra un navegador descontrolado: 3000 eventos por persona por hora.
  if (select count(*) from public.app_events
      where profile_id = v_profile.id and received_at > now() - interval '1 hour') >= 3000 then
    return 0;
  end if;

  for v_event in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(v_event) <> 'object'
      or coalesce(v_event->>'id', '') !~ v_uuid
      or coalesce(v_event->>'session_id', '') !~ v_uuid
      or coalesce(v_event->>'event', '') !~ '^[a-z][a-z0-9_]{1,47}$'
      or coalesce(v_event->>'surface', '') not in ('academia', 'catalogo') then
      continue;
    end if;
    -- Las acciones del equipo solo cuentan si las manda alguien del equipo: un alumno no
    -- puede inflar «pagos registrados» ni otras métricas de administración.
    if v_profile.role::text not in ('admin', 'teacher') and (v_event->>'event') = any (v_staff_events) then
      continue;
    end if;

    begin
      v_at := (v_event->>'at')::timestamptz;
    exception when others then
      v_at := null;
    end;
    -- Relojes adelantados o lotes muy viejos: se usa la hora del servidor.
    if v_at is null or v_at > now() + interval '5 minutes' or v_at < now() - interval '7 days' then
      v_at := now();
    end if;

    v_props := case when jsonb_typeof(v_event->'props') = 'object' then v_event->'props' else '{}'::jsonb end;
    if octet_length(v_props::text) > 2000 then
      v_props := jsonb_build_object('truncated', true);
    end if;
    v_device := case when jsonb_typeof(v_event->'device') = 'object' then v_event->'device' else '{}'::jsonb end;
    if octet_length(v_device::text) > 600 then
      v_device := '{}'::jsonb;
    end if;

    insert into public.app_events (
      client_event_id, occurred_at, profile_id, role, level, view_role, session_id, device_id,
      surface, event, route, props, device, app_version
    ) values (
      (v_event->>'id')::uuid,
      v_at,
      v_profile.id,
      v_profile.role::text,
      v_profile.level,
      case when v_event->>'view_role' in ('student', 'teacher', 'admin', 'guardian') then v_event->>'view_role' end,
      (v_event->>'session_id')::uuid,
      case when coalesce(v_event->>'device_id', '') ~ v_uuid then (v_event->>'device_id')::uuid end,
      v_event->>'surface',
      v_event->>'event',
      left(nullif(v_event->>'route', ''), 60),
      v_props,
      v_device,
      left(nullif(v_event->>'app_version', ''), 40)
    )
    on conflict (client_event_id) do nothing;
    get diagnostics v_rows = row_count;
    v_saved := v_saved + v_rows;
  end loop;

  return v_saved;
end;
$$;

revoke all on function public.log_events(jsonb) from public, anon;
grant execute on function public.log_events(jsonb) to authenticated;

-- 4. Preferencias de cada quien ----------------------------------------------------------
-- p_notice_seen = true marca el aviso como leído. p_opt_out null = no cambia.
create or replace function public.set_my_analytics_prefs(p_notice_seen boolean default null, p_opt_out boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para continuar.';
  end if;
  update public.profiles
     set analytics_notice_seen_at = case when p_notice_seen then coalesce(analytics_notice_seen_at, now()) else analytics_notice_seen_at end,
         analytics_opt_out = coalesce(p_opt_out, analytics_opt_out)
   where user_id = auth.uid()
  returning * into v_row;
  if not found then
    raise exception 'Tu cuenta todavía no tiene un perfil asignado.';
  end if;
  return jsonb_build_object(
    'analytics_opt_out', v_row.analytics_opt_out,
    'analytics_notice_seen_at', v_row.analytics_notice_seen_at
  );
end;
$$;

revoke all on function public.set_my_analytics_prefs(boolean, boolean) from public, anon;
grant execute on function public.set_my_analytics_prefs(boolean, boolean) to authenticated;

-- 5. Tablero ---------------------------------------------------------------------------------
-- p_from, p_to: fechas de Guatemala, ambas incluidas.
-- p_roles: null = todos; si no, p. ej. '{student}' o '{student,teacher}'.
-- p_level: null = todos los niveles; si no, el texto exacto de profiles.level.
-- p_exclude_samples: deja fuera los perfiles de muestra (teléfono 5555-01xx).
create or replace function public.analytics_dashboard(
  p_from date,
  p_to date,
  p_roles text[] default null,
  p_level text default null,
  p_exclude_samples boolean default true
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz constant text := 'America/Guatemala';
  v_from timestamptz;
  v_to timestamptz;
  v_ret_start date;
  v_scan_from timestamptz;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado: el tablero de uso es solo para administración.';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Rango de fechas inválido.';
  end if;
  if p_to - p_from > 400 then
    raise exception 'El rango máximo es de 400 días.';
  end if;
  v_from := (p_from::timestamp) at time zone v_tz;
  v_to := ((p_to + 1)::timestamp) at time zone v_tz;
  -- Retención: 8 cohortes semanales que terminan en la semana de p_to.
  v_ret_start := date_trunc('week', p_to::timestamp)::date - 49;
  -- Solo se leen las filas que hacen falta: el rango, los últimos 30 días hasta p_to y las
  -- 8 semanas de retención. Primera y última vez salen de un agregado aparte por índice.
  v_scan_from := least(v_from, ((p_to - 29)::timestamp) at time zone v_tz, (v_ret_start::timestamp) at time zone v_tz);

  with
  people as (
    select p.id, p.role::text as role, p.level, p.first_name, p.last_name, p.user_id,
           (select c.card_number from public.cards c where c.student_id = p.id limit 1) as card_number
    from public.profiles p
    where (p_roles is null or p.role::text = any(p_roles))
      and (p_level is null or p.level = p_level)
      and (not p_exclude_samples or regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') !~ '^(502)?555501')
  ),
  -- Primera y última vez de cada persona, en todo el historial.
  -- Cada min/max usa el índice (profile_id, occurred_at): una lectura por persona.
  seen as (
    select pp.id as profile_id,
           (select min(e.occurred_at) from public.app_events e where e.profile_id = pp.id) as first_at,
           (select max(e.occurred_at) from public.app_events e where e.profile_id = pp.id and e.occurred_at < v_to) as last_seen
    from people pp
  ),
  last_seen as (
    select profile_id, last_seen from seen
  ),
  -- Eventos de las personas filtradas desde v_scan_from hasta p_to.
  all_ev as (
    select e.* from public.app_events e join people pp on pp.id = e.profile_id
    where e.occurred_at >= v_scan_from and e.occurred_at < v_to
  ),
  ev as (
    select e.*, (e.occurred_at at time zone v_tz) as local_at
    from all_ev e
    where e.occurred_at >= v_from and e.occurred_at < v_to
  ),
  sessions as (
    select session_id, min(profile_id::text)::uuid as profile_id,
           min(occurred_at) as started, max(occurred_at) as ended, count(*) as events,
           min(device->>'type') as device_type, min(device->>'os') as os,
           bool_or(device->>'pwa' = 'true') as pwa
    from ev group by session_id
  ),
  kpis as (
    select jsonb_build_object(
      'active_users', (select count(distinct profile_id) from ev),
      'sessions', (select count(*) from sessions),
      'events', (select count(*) from ev),
      'avg_session_minutes', (select round(avg(extract(epoch from ended - started)) / 60.0, 1) from sessions),
      'dau', (select count(distinct profile_id) from all_ev where (occurred_at at time zone v_tz)::date = p_to),
      'wau', (select count(distinct profile_id) from all_ev where (occurred_at at time zone v_tz)::date > p_to - 7),
      'mau', (select count(distinct profile_id) from all_ev where (occurred_at at time zone v_tz)::date > p_to - 30),
      'people_with_account', (select count(*) from people where user_id is not null),
      'people_never_used', (select count(*) from people pp where pp.user_id is not null
                              and not exists (select 1 from last_seen ls where ls.profile_id = pp.id and ls.last_seen is not null)),
      'video_opens', (select count(*) from ev where event = 'video_open'),
      'video_completes', (select count(*) from ev where event = 'video_complete'),
      'logins', (select count(*) from ev where event = 'login'),
      -- Los pagos los registra el equipo: se cuentan sin el filtro de rol ni de nivel.
      'payments_registered', (select count(*) from public.app_events e
                              join public.profiles sp on sp.id = e.profile_id
                              where e.event = 'payment_registered' and e.role in ('admin', 'teacher')
                                and e.occurred_at >= v_from and e.occurred_at < v_to
                                and (not p_exclude_samples or regexp_replace(coalesce(sp.phone, ''), '\D', '', 'g') !~ '^(502)?555501'))
    ) as j
  ),
  by_day as (
    select coalesce(jsonb_agg(jsonb_build_object('day', d, 'users', u, 'sessions', s) order by d), '[]'::jsonb) as j
    from (select local_at::date as d, count(distinct profile_id) as u, count(distinct session_id) as s
          from ev group by 1) x
  ),
  by_week as (
    select coalesce(jsonb_agg(jsonb_build_object('week', w, 'role', r, 'users', u) order by w, r), '[]'::jsonb) as j
    from (select date_trunc('week', local_at)::date as w, role as r, count(distinct profile_id) as u
          from ev group by 1, 2) x
  ),
  screen_times as (
    select route, profile_id,
           least(extract(epoch from lead(occurred_at) over (partition by session_id order by occurred_at, id) - occurred_at), 1800) as secs,
           event
    from ev
  ),
  top_screens as (
    select coalesce(jsonb_agg(jsonb_build_object('route', route, 'views', v, 'users', u, 'avg_seconds', a) order by v desc), '[]'::jsonb) as j
    from (select route, count(*) as v, count(distinct profile_id) as u, round(avg(secs)) as a
          from screen_times where event = 'screen_view' and route is not null
          group by route order by count(*) desc limit 30) x
  ),
  features as (
    select coalesce(jsonb_agg(jsonb_build_object('event', event, 'role', role, 'count', c, 'users', u) order by c desc), '[]'::jsonb) as j
    from (select event, role, count(*) as c, count(distinct profile_id) as u
          from ev where event not in ('screen_view', 'video_progress', 'app_error')
          group by 1, 2 order by count(*) desc limit 80) x
  ),
  -- Un video puede mandar varios video_close en la misma sesión (al ocultar la página y al
  -- cerrar): son acumulados, así que se toma el mayor por sesión y video.
  closes as (
    select props->>'video_id' as video_id, session_id,
           max((props->>'max_pct')::numeric) filter (where props->>'max_pct' ~ '^[0-9]+(\.[0-9]+)?$') as max_pct,
           max((props->>'watched_seconds')::numeric) filter (where props->>'watched_seconds' ~ '^[0-9]+(\.[0-9]+)?$') as watched,
           max(100.0 * (props->>'steps_seen')::numeric / nullif((props->>'steps_total')::numeric, 0))
             filter (where props->>'steps_seen' ~ '^[0-9]+$' and props->>'steps_total' ~ '^[0-9]+$') as steps_pct
    from ev where event = 'video_close' and props ? 'video_id'
    group by 1, 2
  ),
  close_stats as (
    select video_id, round(avg(max_pct)) as avg_max_pct, round(avg(steps_pct)) as avg_steps_seen_pct,
           round(sum(watched) / 60.0, 1) as watched_minutes
    from closes group by 1
  ),
  video_counts as (
    select props->>'video_id' as video_id,
           max(props->>'title') as title,
           count(*) filter (where event = 'video_open') as opens,
           count(distinct profile_id) filter (where event = 'video_open') as users,
           count(*) filter (where event = 'video_complete') as completes,
           count(*) filter (where event = 'video_progress' and props->>'milestone' = '25') as p25,
           count(*) filter (where event = 'video_progress' and props->>'milestone' = '50') as p50,
           count(*) filter (where event = 'video_progress' and props->>'milestone' = '75') as p75,
           count(*) filter (where event = 'video_progress' and props->>'milestone' = '90') as p90
    from ev
    where event in ('video_open', 'video_complete', 'video_progress', 'video_close') and props ? 'video_id'
    group by 1
  ),
  videos as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'video_id', vc.video_id, 'title', vc.title, 'opens', vc.opens, 'users', vc.users,
             'completes', vc.completes, 'avg_max_pct', cs.avg_max_pct,
             'avg_steps_seen_pct', cs.avg_steps_seen_pct, 'watched_minutes', cs.watched_minutes,
             'p25', vc.p25, 'p50', vc.p50, 'p75', vc.p75, 'p90', vc.p90
           ) order by vc.opens desc, vc.video_id), '[]'::jsonb) as j
    from video_counts vc left join close_stats cs on cs.video_id = vc.video_id
  ),
  steps as (
    select coalesce(jsonb_agg(jsonb_build_object('video_id', v, 'step_name', s, 'jumps', c, 'repeats', r, 'users', u) order by c + r desc), '[]'::jsonb) as j
    from (select props->>'video_id' as v, props->>'step_name' as s,
                 count(*) filter (where props->>'mode' = 'jump') as c,
                 count(*) filter (where props->>'mode' in ('loop', 'repeat')) as r,
                 count(distinct profile_id) as u
          from ev where event = 'step_jump'
          group by 1, 2 order by count(*) desc limit 50) x
  ),
  searches as (
    select coalesce(jsonb_agg(jsonb_build_object('query', q, 'count', c, 'zero_results', z, 'users', u) order by c desc), '[]'::jsonb) as j
    from (select lower(trim(props->>'query')) as q, count(*) as c,
                 count(*) filter (where props->>'results_count' = '0') as z,
                 count(distinct profile_id) as u
          from ev where event = 'catalog_search' and coalesce(trim(props->>'query'), '') <> ''
          group by 1 order by count(*) desc limit 40) x
  ),
  -- Embudo en orden: entró (app_open) -> abrió el catálogo -> abrió un video -> terminó un video.
  -- Cada paso cuenta solo si ocurrió después del paso anterior. Una sola pasada con ventanas
  -- (sin joins), para que el planificador no elija bucles anidados sobre el CTE.
  fe as (
    select profile_id, occurred_at,
           case when event = 'app_open' and surface = 'catalogo' then 2
                when event = 'app_open' then 1
                when event = 'video_open' then 3
                else 4 end as stage
    from ev where event in ('app_open', 'video_open', 'video_complete')
  ),
  fw1 as (
    select fe.*, min(occurred_at) filter (where stage = 2) over (partition by profile_id) as t2
    from fe
  ),
  fw2 as (
    select fw1.*, min(occurred_at) filter (where stage = 3 and occurred_at >= t2) over (partition by profile_id) as t3
    from fw1
  ),
  funnel as (
    select jsonb_build_array(
      jsonb_build_object('step', 'Entró a la app', 'users', count(distinct profile_id) filter (where stage in (1, 2))),
      jsonb_build_object('step', 'Abrió los videos', 'users', count(distinct profile_id) filter (where t2 is not null)),
      jsonb_build_object('step', 'Abrió un video', 'users', count(distinct profile_id) filter (where t3 is not null)),
      jsonb_build_object('step', 'Terminó un video', 'users', count(distinct profile_id) filter (where stage = 4 and occurred_at >= t3))
    ) as j
    from fw2
  ),
  -- Retención semanal: cohortes por la semana de su primer evento (8 semanas hasta p_to).
  first_seen as (
    select profile_id, date_trunc('week', first_at at time zone v_tz)::date as cohort
    from seen where first_at >= (v_ret_start::timestamp) at time zone v_tz
  ),
  active_weeks as (
    select distinct profile_id, date_trunc('week', occurred_at at time zone v_tz)::date as wk from all_ev
  ),
  cohorts as (
    select generate_series(date_trunc('week', p_to::timestamp)::date - 49,
                           date_trunc('week', p_to::timestamp)::date, interval '7 days')::date as cohort
  ),
  cohort_size as (
    select cohort, count(*) as n from first_seen group by 1
  ),
  ret_counts as (
    select f.cohort, (a.wk - f.cohort) / 7 as k, count(*) as n
    from first_seen f join active_weeks a on a.profile_id = f.profile_id
    where f.cohort >= (select min(cohort) from cohorts) and a.wk >= f.cohort
    group by 1, 2
  ),
  retention as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'cohort', c.cohort,
             'size', coalesce((select n from cohort_size cs where cs.cohort = c.cohort), 0),
             'weeks', (select jsonb_agg(
                         case when c.cohort + 7 * g.k > date_trunc('week', p_to::timestamp)::date then null
                              else coalesce((select r.n from ret_counts r where r.cohort = c.cohort and r.k = g.k), 0) end
                         order by g.k)
                       from generate_series(0, 7) as g(k))
           ) order by c.cohort), '[]'::jsonb) as j
    from cohorts c
  ),
  by_level as (
    select coalesce(jsonb_agg(jsonb_build_object('level', l, 'users', u, 'sessions', s, 'video_opens', vo, 'video_completes', vc) order by u desc), '[]'::jsonb) as j
    from (select coalesce(level, 'Sin nivel') as l, count(distinct profile_id) as u, count(distinct session_id) as s,
                 count(*) filter (where event = 'video_open') as vo,
                 count(*) filter (where event = 'video_complete') as vc
          from ev where role = 'student' group by 1) x
  ),
  devices as (
    select coalesce(jsonb_agg(jsonb_build_object('device_type', t, 'os', o, 'pwa', p, 'sessions', s, 'users', u) order by s desc), '[]'::jsonb) as j
    from (select coalesce(device_type, 'desconocido') as t, coalesce(os, 'desconocido') as o, coalesce(pwa, false) as p,
                 count(*) as s, count(distinct profile_id) as u
          from sessions group by 1, 2, 3) x
  ),
  heatmap as (
    select coalesce(jsonb_agg(jsonb_build_object('dow', d, 'hour', h, 'sessions', s) order by d, h), '[]'::jsonb) as j
    from (select extract(isodow from started at time zone v_tz)::int as d,
                 extract(hour from started at time zone v_tz)::int as h,
                 count(*) as s
          from sessions group by 1, 2) x
  ),
  errors as (
    select coalesce(jsonb_agg(jsonb_build_object('message', m, 'count', c, 'users', u, 'last', l) order by c desc), '[]'::jsonb) as j
    from (select left(props->>'message', 160) as m, count(*) as c, count(distinct profile_id) as u, max(occurred_at) as l
          from ev where event = 'app_error' group by 1 order by count(*) desc limit 20) x
  ),
  range_stats as (
    select profile_id,
           count(distinct session_id) as sessions,
           count(distinct local_at::date) as active_days,
           count(*) filter (where event = 'video_open') as video_opens,
           count(*) filter (where event = 'video_complete') as video_completes
    from ev group by 1
  ),
  person_stats as (
    select pp.id, pp.role, pp.level, pp.card_number,
           trim(coalesce(pp.first_name, '') || ' ' || coalesce(pp.last_name, '')) as name,
           pp.user_id is not null as has_account,
           ls.last_seen,
           coalesce(rs.sessions, 0) as sessions,
           coalesce(rs.active_days, 0) as active_days,
           coalesce(rs.video_opens, 0) as video_opens,
           coalesce(rs.video_completes, 0) as video_completes
    from people pp
    left join last_seen ls on ls.profile_id = pp.id
    left join range_stats rs on rs.profile_id = pp.id
  ),
  people_list as (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.last_seen desc nulls last, x.name), '[]'::jsonb) as j
    from (select * from person_stats order by last_seen desc nulls last, name limit 500) x
  )
  select jsonb_build_object(
    'range', jsonb_build_object('from', p_from, 'to', p_to, 'roles', p_roles, 'level', p_level),
    'kpis', (select j from kpis),
    'active_by_day', (select j from by_day),
    'active_by_week', (select j from by_week),
    'top_screens', (select j from top_screens),
    'features', (select j from features),
    'videos', (select j from videos),
    'steps', (select j from steps),
    'searches', (select j from searches),
    'funnel', (select j from funnel),
    'retention', (select j from retention),
    'by_level', (select j from by_level),
    'devices', (select j from devices),
    'heatmap', (select j from heatmap),
    'errors', (select j from errors),
    'people', (select j from people_list)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.analytics_dashboard(date, date, text[], text, boolean) from public, anon;
grant execute on function public.analytics_dashboard(date, date, text[], text, boolean) to authenticated;

-- 6. Línea de tiempo de una persona ---------------------------------------------------------
create or replace function public.analytics_person(p_profile_id uuid, p_limit integer default 300)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado: el tablero de uso es solo para administración.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'at', x.occurred_at, 'event', x.event, 'surface', x.surface, 'route', x.route,
             'view_role', x.view_role, 'session_id', x.session_id, 'props', x.props, 'device', x.device
           ) order by x.occurred_at desc, x.id desc)
    from (select * from public.app_events
          where profile_id = p_profile_id
          order by occurred_at desc, id desc
          limit least(greatest(coalesce(p_limit, 300), 1), 1000)) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.analytics_person(uuid, integer) from public, anon;
grant execute on function public.analytics_person(uuid, integer) to authenticated;

-- 7. Limpieza --------------------------------------------------------------------------------
-- Borra los eventos de más de p_days días (por defecto 13 meses). Devuelve cuántos borró.
create or replace function public.analytics_purge(p_days integer default 395)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado.';
  end if;
  if p_days is null or p_days < 30 then
    raise exception 'Se guardan al menos 30 días.';
  end if;
  delete from public.app_events where occurred_at < now() - make_interval(days => p_days);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.analytics_purge(integer) from public, anon;
grant execute on function public.analytics_purge(integer) to authenticated;

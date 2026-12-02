-- Migración 018: comentarios de alumnos (feedback) con bandeja para administración.
-- Ejecutar después de 015 (y de 016/017 si ya están). No depende de 014, 016 ni 017.
-- Se puede correr más de una vez. No cambia ninguna tabla existente.
--
-- Lo pidió Mariano el 01/12/2026: que los alumnos puedan mandar su opinión desde la app.
--
-- Qué crea:
--   1. Tabla feedback: un renglón por comentario. RLS: cada quien lee solo los suyos (con
--      nombre); administración los ve solo por feedback_inbox. Nadie escribe directo: solo por las RPC.
--   2. Tablas feedback_quota y feedback_quota_salt: tope de 5 comentarios por persona por día
--      (hora de Guatemala). La persona se guarda como un resumen md5 con una sal aleatoria del día
--      que se borra con el primer comentario de un día posterior, así el tope no dice quién mandó un anónimo. Nadie las lee ni las
--      escribe desde la app.
--   3. RPC submit_feedback(...)         -> cualquier usuario con sesión: manda un comentario.
--   4. RPC mark_feedback_replies_seen() -> cada quien: marca como vistas las respuestas.
--   5. RPC feedback_inbox(...)          -> solo administración: bandeja con filtros y conteos.
--                                          Los anónimos aparecen desde el día siguiente.
--   6. RPC feedback_update(...)         -> solo administración: cambia estado o responde.
--
-- Comentario anónimo: no se guarda quién lo mandó (author_id y author_level quedan vacíos)
-- y la hora (created_at y updated_at) se guarda redondeada al día, para que no se pueda cruzar
-- con la analítica de uso (017). Solo queda el rol (alumno, maestro, encargado). No hay columna
-- de orden de llegada, y la app no puede leer client_id ni updated_at. Un anónimo no se puede
-- responder ni aparece en «Mis comentarios» de quien lo mandó.
-- Límite honesto: quien administra la base en el panel de Supabase podría deducir el autor de un
-- anónimo el mismo día (tiene acceso a todo, incluidos los registros del servidor); desde la app,
-- nadie, tampoco administración: la bandeja muestra y cuenta los anónimos recién desde el día
-- siguiente, para que no se pueda saber la hora de llegada viéndola en vivo.

begin;

-- 1. Comentarios --------------------------------------------------------------------------
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,                                -- lo genera el navegador; evita duplicados al reintentar
  created_at timestamptz not null default now(),          -- anónimos: medianoche de Guatemala de ese día
  author_id uuid references public.profiles(id) on delete set null,   -- null si es anónimo
  author_role text not null check (author_role in ('student', 'teacher', 'admin', 'guardian')),
  author_level text,                                      -- null si es anónimo
  topic text not null check (topic in ('clases', 'maestros', 'videos', 'app', 'academia', 'otro')),
  class_id text references public.classes(id) on delete set null,
  rating smallint check (rating is null or rating between 1 and 5),
  message text not null check (char_length(message) between 3 and 1000),
  anonymous boolean not null default false,
  status text not null default 'nuevo' check (status in ('nuevo', 'leido', 'resuelto')),
  reply text check (reply is null or char_length(reply) between 1 and 1000),
  replied_at timestamptz,
  replied_by uuid references public.profiles(id) on delete set null,
  reply_seen_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint feedback_anonymous_has_no_author check (not anonymous or (author_id is null and author_level is null and reply is null))
);

create unique index if not exists feedback_client_id_key on public.feedback (client_id);
create index if not exists feedback_status_created_idx on public.feedback (status, created_at desc);
create index if not exists feedback_author_idx on public.feedback (author_id, created_at desc);
create index if not exists feedback_created_idx on public.feedback (created_at desc, id);

alter table public.feedback enable row level security;

drop policy if exists feedback_author_read on public.feedback;
create policy feedback_author_read on public.feedback
  for select using (author_id is not null and author_id = public.current_profile_id());

-- Administración no lee la tabla directo: solo por feedback_inbox, que esconde los anónimos
-- del día. Si existiera la política de un borrador anterior, se quita.
drop policy if exists feedback_admin_read on public.feedback;

-- Sin políticas de insert/update/delete: con RLS activo nadie escribe directo.
-- Se lee solo por columnas: client_id y updated_at no salen a la app.
revoke all on public.feedback from anon, authenticated;
grant select (id, created_at, author_id, author_role, author_level, topic, class_id, rating, message,
              anonymous, status, reply, replied_at, replied_by, reply_seen_at)
  on public.feedback to authenticated;

-- 2. Tope diario ----------------------------------------------------------------------------
create table if not exists public.feedback_quota_salt (
  day date primary key,
  salt text not null default gen_random_uuid()::text
);
create table if not exists public.feedback_quota (
  quota_key text not null,                                -- md5(sal del día || perfil); no es el perfil
  day date not null,
  sent integer not null default 0,
  primary key (quota_key, day)
);
-- Un borrador anterior de esta migración guardaba profile_id en feedback_quota (nunca se corrió
-- en Supabase). Si existiera, se reemplaza: es una tabla de un solo día, no hay nada que perder.
do $$ begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'feedback_quota' and column_name = 'profile_id') then
    drop table public.feedback_quota;
    create table public.feedback_quota (
      quota_key text not null, day date not null, sent integer not null default 0,
      primary key (quota_key, day));
  end if;
end $$;
alter table public.feedback_quota_salt enable row level security;
alter table public.feedback_quota enable row level security;
revoke all on public.feedback_quota_salt from anon, authenticated;
revoke all on public.feedback_quota from anon, authenticated;

-- 3. Mandar un comentario -------------------------------------------------------------------
create or replace function public.submit_feedback(
  p_client_id uuid,
  p_topic text,
  p_message text,
  p_rating integer default null,
  p_class_id text default null,
  p_anonymous boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles%rowtype;
  v_message text := btrim(coalesce(p_message, ''));
  v_topic text := lower(btrim(coalesce(p_topic, '')));
  v_anonymous boolean := coalesce(p_anonymous, false);
  v_class_id text := nullif(btrim(coalesce(p_class_id, '')), '');
  v_today date := (now() at time zone 'America/Guatemala')::date;
  v_sent integer;
  v_salt text;
  v_stamp timestamptz;
  v_row public.feedback%rowtype;
begin
  select * into v_profile from public.profiles where user_id = auth.uid() limit 1;
  if v_profile.id is null then
    raise exception 'Tu cuenta no tiene un perfil en la academia. Avisa en recepción.' using errcode = 'P0001';
  end if;
  if p_client_id is null then
    raise exception 'Falta el identificador del comentario. Recarga la página e intenta de nuevo.' using errcode = '22023';
  end if;

  -- Reintento del mismo envío: no se guarda dos veces ni cuenta para el tope. No devuelve
  -- nada del comentario original (podría ser de otra persona, o anónimo).
  if exists (select 1 from public.feedback where client_id = p_client_id) then
    return jsonb_build_object('id', null, 'duplicate', true);
  end if;

  if v_topic not in ('clases', 'maestros', 'videos', 'app', 'academia', 'otro') then
    raise exception 'Elige sobre qué es tu comentario.' using errcode = '22023';
  end if;
  if char_length(v_message) < 3 then
    raise exception 'Escribe tu comentario (al menos unas palabras).' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Tu comentario es muy largo: máximo 1000 caracteres.' using errcode = '22023';
  end if;
  if p_rating is not null and (p_rating < 1 or p_rating > 5) then
    raise exception 'La calificación va de 1 a 5.' using errcode = '22023';
  end if;
  -- La clase solo aplica a comentarios de clases o maestros; en los demás se ignora.
  if v_topic not in ('clases', 'maestros') then
    v_class_id := null;
  end if;
  if v_class_id is not null and not exists (select 1 from public.classes where id = v_class_id) then
    raise exception 'Esa clase ya no existe. Recarga la página e intenta de nuevo.' using errcode = '22023';
  end if;

  v_stamp := case when v_anonymous then (v_today::timestamp at time zone 'America/Guatemala') else now() end;
  insert into public.feedback (client_id, created_at, updated_at, author_id, author_role, author_level,
                               topic, class_id, rating, message, anonymous)
  values (
    p_client_id, v_stamp, v_stamp,
    case when v_anonymous then null else v_profile.id end,
    v_profile.role::text,
    case when v_anonymous then null else v_profile.level end,
    v_topic, v_class_id, p_rating::smallint, v_message, v_anonymous
  )
  on conflict (client_id) do nothing
  returning * into v_row;
  if v_row.id is null then
    -- Otro envío con el mismo client_id ganó la carrera: no cuenta para el tope.
    return jsonb_build_object('id', null, 'duplicate', true);
  end if;

  -- Tope diario. Si se pasa, la excepción deshace también el insert de arriba.
  insert into public.feedback_quota_salt (day) values (v_today) on conflict (day) do nothing;
  select salt into v_salt from public.feedback_quota_salt where day = v_today;
  insert into public.feedback_quota as q (quota_key, day, sent)
  values (md5(v_salt || ':' || v_profile.id::text), v_today, 1)
  on conflict (quota_key, day) do update set sent = q.sent + 1
  returning sent into v_sent;
  if v_sent > 5 then
    raise exception 'Ya mandaste 5 comentarios hoy. Puedes mandar más mañana.' using errcode = 'P0001';
  end if;
  -- Lo de días anteriores ya no sirve: sin la sal, nadie puede ligar un conteo a una persona.
  delete from public.feedback_quota where day < v_today;
  delete from public.feedback_quota_salt where day < v_today;

  return jsonb_build_object('id', v_row.id, 'anonymous', v_row.anonymous, 'duplicate', false);
end;
$$;

-- 4. Marcar respuestas como vistas -------------------------------------------------------------
create or replace function public.mark_feedback_replies_seen()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile_id uuid := public.current_profile_id();
  v_count integer;
begin
  if v_profile_id is null then
    return 0;
  end if;
  update public.feedback
     set reply_seen_at = now()
   where author_id = v_profile_id
     and reply is not null
     and reply_seen_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 5. Bandeja de administración ---------------------------------------------------------------
-- p_status: 'nuevo' | 'leido' | 'resuelto' | null (todos). p_topic: un tema o null.
-- p_limit 0 devuelve solo los conteos (para el aviso del Inicio).
create or replace function public.feedback_inbox(
  p_status text default null,
  p_topic text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 0), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  -- Medianoche de hoy en Guatemala: un anónimo de hoy todavía no se muestra ni se cuenta.
  v_cutoff timestamptz := ((now() at time zone 'America/Guatemala')::date)::timestamp at time zone 'America/Guatemala';
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado.' using errcode = '42501';
  end if;

  with visible as (
    select * from public.feedback where not anonymous or created_at < v_cutoff
  )
  select jsonb_build_object(
    'counts', (
      select jsonb_build_object(
        'nuevo', count(*) filter (where status = 'nuevo'),
        'leido', count(*) filter (where status = 'leido'),
        'resuelto', count(*) filter (where status = 'resuelto'),
        'total', count(*)
      ) from visible
    ),
    'rating_30d', (
      select jsonb_build_object('avg', round(avg(rating)::numeric, 1), 'count', count(rating))
      from visible
      where rating is not null and created_at >= now() - interval '30 days'
    ),
    'by_topic', (
      select coalesce(jsonb_object_agg(topic, n), '{}'::jsonb)
      from (select topic, count(*) as n from visible where status <> 'resuelto' group by topic) t
    ),
    'filtered_total', (
      select count(*) from visible f
      where (p_status is null or f.status = p_status)
        and (p_topic is null or f.topic = p_topic)
    ),
    'items', (
      select coalesce(jsonb_agg(item order by ord_created desc, ord_id), '[]'::jsonb)
      from (
        select f.created_at as ord_created, f.id as ord_id,
          jsonb_build_object(
            'id', f.id,
            'created_at', f.created_at,
            'anonymous', f.anonymous,
            'author_id', f.author_id,
            'author_name', case when f.anonymous then null
                                else nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), '') end,
            'author_phone', case when f.anonymous then null else p.phone end,
            'card_number', case when f.anonymous then null else c.card_number end,
            'author_role', f.author_role,
            'author_level', f.author_level,
            'topic', f.topic,
            'class_id', f.class_id,
            'class_name', cl.name,
            'class_weekday', cl.weekday,
            'class_time', cl.time,
            'class_teacher', coalesce(nullif(btrim(coalesce(t.first_name, '') || ' ' || coalesce(t.last_name, '')), ''), cl.teacher_name),
            'rating', f.rating,
            'message', f.message,
            'status', f.status,
            'reply', f.reply,
            'replied_at', f.replied_at,
            'replied_by_name', nullif(btrim(coalesce(r.first_name, '') || ' ' || coalesce(r.last_name, '')), ''),
            'reply_seen_at', f.reply_seen_at
          ) as item
        from visible f
        left join public.profiles p on p.id = f.author_id
        left join public.cards c on c.student_id = f.author_id
        left join public.classes cl on cl.id = f.class_id
        left join public.profiles t on t.id = cl.teacher_id
        left join public.profiles r on r.id = f.replied_by
        where (p_status is null or f.status = p_status)
          and (p_topic is null or f.topic = p_topic)
        order by f.created_at desc, f.id
        limit v_limit offset v_offset
      ) rows
    )
  ) into v_result;

  return v_result;
end;
$$;

-- 6. Cambiar estado o responder ----------------------------------------------------------------
-- p_status null = no cambia. p_reply null = no cambia; '' = borra la respuesta.
-- Responder sin decir estado deja el comentario «resuelto».
create or replace function public.feedback_update(
  p_id uuid,
  p_status text default null,
  p_reply text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.feedback%rowtype;
  v_reply text := case when p_reply is null then null else btrim(p_reply) end;
  v_status text := nullif(lower(btrim(coalesce(p_status, ''))), '');
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado.' using errcode = '42501';
  end if;
  select * into v_row from public.feedback where id = p_id for update;
  if not found then
    raise exception 'Ese comentario ya no existe.' using errcode = 'P0002';
  end if;
  if v_status is not null and v_status not in ('nuevo', 'leido', 'resuelto') then
    raise exception 'Estado no válido.' using errcode = '22023';
  end if;
  if v_reply is not null and v_reply <> '' then
    if v_row.anonymous then
      raise exception 'Este comentario es anónimo: no se puede responder.' using errcode = 'P0001';
    end if;
    if char_length(v_reply) > 1000 then
      raise exception 'La respuesta es muy larga: máximo 1000 caracteres.' using errcode = '22023';
    end if;
  end if;

  update public.feedback set
    reply = case when v_reply is null then reply when v_reply = '' then null else v_reply end,
    replied_at = case when v_reply is null then replied_at when v_reply = '' then null
                      when v_reply is distinct from reply then now() else replied_at end,
    replied_by = case when v_reply is null then replied_by when v_reply = '' then null
                      when v_reply is distinct from reply then public.current_profile_id() else replied_by end,
    reply_seen_at = case when v_reply is null then reply_seen_at when v_reply = '' then null
                         when v_reply is distinct from reply then null else reply_seen_at end,
    status = coalesce(v_status, case when v_reply is not null and v_reply <> '' then 'resuelto' else status end),
    updated_at = now()
  where id = p_id
  returning * into v_row;

  return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'reply', v_row.reply,
                            'replied_at', v_row.replied_at, 'reply_seen_at', v_row.reply_seen_at);
end;
$$;

revoke all on function public.submit_feedback(uuid, text, text, integer, text, boolean) from public, anon;
revoke all on function public.mark_feedback_replies_seen() from public, anon;
revoke all on function public.feedback_inbox(text, text, integer, integer) from public, anon;
revoke all on function public.feedback_update(uuid, text, text) from public, anon;
grant execute on function public.submit_feedback(uuid, text, text, integer, text, boolean) to authenticated;
grant execute on function public.mark_feedback_replies_seen() to authenticated;
grant execute on function public.feedback_inbox(text, text, integer, integer) to authenticated;
grant execute on function public.feedback_update(uuid, text, text) to authenticated;

commit;

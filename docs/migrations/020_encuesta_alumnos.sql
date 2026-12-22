-- Migración 020: encuesta anónima para alumnos («Ayúdanos a planear tu 2027»).
-- Ejecutar después de 001. No cambia ninguna tabla existente. Se puede correr más de una vez.
--
-- Lo pidió Mariano el 22/12/2026. Complementa los comentarios libres (018) con respuestas
-- que se pueden contar.
--
-- Qué crea:
--   1. Tabla surveys: la encuesta, sus fechas y las respuestas permitidas por pregunta.
--      Los textos que ve el alumno están en SURVEY (academy.js): si cambia uno, cambia el otro.
--   2. Tabla survey_participants: quién ya contestó. No dice qué contestó ni cuándo.
--   3. Tabla survey_responses: qué se contestó. No dice quién ni cuándo.
--   4. RPC my_survey()                 -> alumno: la encuesta abierta y si ya la contestó.
--   5. RPC submit_survey(id, answers)  -> alumno: contesta una sola vez.
--   6. RPC survey_results(id)          -> solo administración: totales, nunca respuestas sueltas,
--                                         y solo desde 5 respuestas.
--
-- Nadie lee ni escribe las tablas desde la app, tampoco administración: solo las RPC.
-- Límite honesto: quien administra la base en el panel de Supabase podría intentar deducir al
-- autor cruzando el orden interno de las filas. Desde la app no se puede.

begin;

create table if not exists public.surveys (
  id text primary key,
  title text not null,
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  questions jsonb not null,
  constraint surveys_dates_check check (closes_at > opens_at)
);

create table if not exists public.survey_participants (
  survey_id text not null references public.surveys(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  primary key (survey_id, profile_id)
);

create table if not exists public.survey_responses (
  id uuid primary key default gen_random_uuid(),
  survey_id text not null references public.surveys(id) on delete cascade,
  answers jsonb not null
);
create index if not exists survey_responses_survey_idx on public.survey_responses (survey_id);

-- Con RLS activo y sin políticas, nadie entra directo a las tablas.
alter table public.surveys enable row level security;
alter table public.survey_participants enable row level security;
alter table public.survey_responses enable row level security;
revoke all on public.surveys from anon, authenticated;
revoke all on public.survey_participants from anon, authenticated;
revoke all on public.survey_responses from anon, authenticated;

-- Para mover las fechas: cambiarlas aquí y volver a correr el archivo.
insert into public.surveys (id, title, opens_at, closes_at, questions) values (
  'plan-2027',
  'Ayúdanos a planear tu 2027',
  '2027-01-04 00:00:00-06',
  '2027-01-19 00:00:00-06',  -- hasta el 18 de enero inclusive, hora de Guatemala
  '{
    "baile": {"type": "choice", "max": 3, "options": ["salsa", "bachata", "bachata_sensual", "salsa_cubana", "pachanga", "merengue", "lady_style", "urbano", "kpop", "otro"]},
    "baile_otro": {"type": "text", "max": 80},
    "dias": {"type": "choice", "max": 7, "options": ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]},
    "horario": {"type": "choice", "max": 5, "options": ["manana", "mediodia", "tarde", "noche", "noche_tarde"]},
    "ritmo": {"type": "choice", "max": 1, "options": ["lento", "bien", "rapido"]},
    "actividades": {"type": "choice", "max": 5, "options": ["talleres", "sociales", "presentaciones", "privadas", "salidas"]},
    "app": {"type": "choice", "max": 7, "options": ["videos", "horarios", "pagos", "musica", "avisos", "otra", "nada"]},
    "recomienda": {"type": "scale", "min": 0, "max": 10},
    "cambio": {"type": "text", "max": 500}
  }'::jsonb
)
on conflict (id) do update set
  title = excluded.title, opens_at = excluded.opens_at,
  closes_at = excluded.closes_at, questions = excluded.questions;

-- La encuesta abierta para quien tiene la sesión. survey_id null = no hay nada que mostrar.
create or replace function public.my_survey()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare
  v_profile public.profiles%rowtype;
  v_survey public.surveys%rowtype;
begin
  select * into v_profile from public.profiles where user_id = auth.uid() limit 1;
  if v_profile.id is null or v_profile.role::text <> 'student' then
    return jsonb_build_object('survey_id', null);
  end if;
  select * into v_survey from public.surveys
   where now() >= opens_at and now() < closes_at
   order by opens_at desc limit 1;
  if v_survey.id is null then
    return jsonb_build_object('survey_id', null);
  end if;
  return jsonb_build_object(
    'survey_id', v_survey.id,
    'answered', exists (select 1 from public.survey_participants
                         where survey_id = v_survey.id and profile_id = v_profile.id)
  );
end;
$$;

create or replace function public.submit_survey(p_survey_id text, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles%rowtype;
  v_survey public.surveys%rowtype;
  v_key text;
  v_value jsonb;
  v_def jsonb;
  v_text text;
  v_clean jsonb := '{}'::jsonb;
begin
  select * into v_profile from public.profiles where user_id = auth.uid() limit 1;
  if v_profile.id is null or v_profile.role::text <> 'student' then
    raise exception 'La encuesta es solo para alumnos.' using errcode = 'P0001';
  end if;
  select * into v_survey from public.surveys where id = p_survey_id;
  if v_survey.id is null or now() < v_survey.opens_at or now() >= v_survey.closes_at then
    raise exception 'Esta encuesta no está abierta en este momento.' using errcode = 'P0001';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'No se pudieron leer tus respuestas. Intenta de nuevo.' using errcode = '22023';
  end if;

  for v_key, v_value in select e.key, e.value from jsonb_each(p_answers) e loop
    v_def := v_survey.questions -> v_key;
    if v_def is null then
      raise exception 'La encuesta cambió. Recarga la página e intenta de nuevo.' using errcode = '22023';
    end if;

    if v_def ->> 'type' = 'choice' then
      if jsonb_typeof(v_value) <> 'array' then
        raise exception 'Hay una respuesta no válida. Recarga la página e intenta de nuevo.' using errcode = '22023';
      end if;
      -- Cada opción debe existir, sin repetirse y sin pasar del máximo de la pregunta.
      if jsonb_array_length(v_value) > (v_def ->> 'max')::integer
         or not (v_value <@ (v_def -> 'options'))
         or (select count(*) <> count(distinct o.value) from jsonb_array_elements(v_value) o) then
        raise exception 'Hay una respuesta no válida. Recarga la página e intenta de nuevo.' using errcode = '22023';
      end if;
      if jsonb_array_length(v_value) > 0 then
        v_clean := v_clean || jsonb_build_object(v_key, v_value);
      end if;

    elsif v_def ->> 'type' = 'scale' then
      if v_value::text !~ '^[0-9]{1,2}$' then
        raise exception 'Hay una respuesta no válida. Recarga la página e intenta de nuevo.' using errcode = '22023';
      end if;
      if v_value::text::integer not between (v_def ->> 'min')::integer and (v_def ->> 'max')::integer then
        raise exception 'Hay una respuesta no válida. Recarga la página e intenta de nuevo.' using errcode = '22023';
      end if;
      v_clean := v_clean || jsonb_build_object(v_key, v_value);

    else
      if jsonb_typeof(v_value) <> 'string' then
        raise exception 'Hay una respuesta no válida. Recarga la página e intenta de nuevo.' using errcode = '22023';
      end if;
      v_text := btrim(p_answers ->> v_key);
      if char_length(v_text) > (v_def ->> 'max')::integer then
        raise exception 'Uno de tus textos es muy largo. Acórtalo e intenta de nuevo.' using errcode = '22023';
      end if;
      if v_text <> '' then
        v_clean := v_clean || jsonb_build_object(v_key, v_text);
      end if;
    end if;
  end loop;

  if v_clean = '{}'::jsonb then
    raise exception 'Contesta al menos una pregunta.' using errcode = '22023';
  end if;

  -- Una vez por alumno. Un reintento (o dos toques seguidos) no guarda nada más.
  insert into public.survey_participants (survey_id, profile_id)
  values (v_survey.id, v_profile.id)
  on conflict do nothing;
  if not found then
    return jsonb_build_object('duplicate', true);
  end if;
  insert into public.survey_responses (survey_id, answers) values (v_survey.id, v_clean);
  return jsonb_build_object('duplicate', false);
end;
$$;

-- Totales para administración. Con menos de 5 respuestas solo dice cuántas van.
create or replace function public.survey_results(p_survey_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare
  c_min constant integer := 5;
  v_survey public.surveys%rowtype;
  v_total integer;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado.' using errcode = '42501';
  end if;
  select * into v_survey from public.surveys where id = p_survey_id;
  if v_survey.id is null then
    raise exception 'Esa encuesta no existe.' using errcode = 'P0002';
  end if;
  select count(*) into v_total from public.survey_responses where survey_id = v_survey.id;

  v_result := jsonb_build_object(
    'survey_id', v_survey.id,
    'opens_at', v_survey.opens_at,
    'closes_at', v_survey.closes_at,
    'total', v_total,
    'min', c_min,
    'ready', v_total >= c_min,
    'students', (select count(*) from public.profiles where role::text = 'student' and user_id is not null)
  );
  if v_total < c_min then
    return v_result;
  end if;

  return v_result || jsonb_build_object(
    -- Cuántas personas contestaron cada pregunta (base de los porcentajes).
    'answered', (
      select coalesce(jsonb_object_agg(q.key,
               (select count(*) from public.survey_responses r
                 where r.survey_id = v_survey.id and r.answers -> q.key is not null)), '{}'::jsonb)
        from jsonb_each(v_survey.questions) q
    ),
    'counts', (
      select coalesce(jsonb_object_agg(by_question.key, by_question.options), '{}'::jsonb)
        from (
          select q.key, jsonb_object_agg(o.value,
                   (select count(*) from public.survey_responses r
                     where r.survey_id = v_survey.id and r.answers -> q.key @> to_jsonb(o.value))) as options
            from jsonb_each(v_survey.questions) q
           cross join lateral jsonb_array_elements_text(q.value -> 'options') o(value)
           where q.value ->> 'type' = 'choice'
           group by q.key
        ) by_question
    ),
    'recommend', (
      select jsonb_build_object(
               'avg', round(avg(s.score), 1),
               'promoters', count(*) filter (where s.score >= 9),
               'passives', count(*) filter (where s.score between 7 and 8),
               'detractors', count(*) filter (where s.score <= 6))
        from (select (answers ->> 'recomienda')::integer as score
                from public.survey_responses
               where survey_id = v_survey.id and answers -> 'recomienda' is not null) s
    ),
    -- Textos sueltos, sin las demás respuestas de la persona y en orden al azar.
    'texts', (
      select coalesce(jsonb_object_agg(t.key, t.items), '{}'::jsonb)
        from (
          select q.key, jsonb_agg(r.answers ->> q.key order by md5(r.id::text || q.key)) as items
            from jsonb_each(v_survey.questions) q
            join public.survey_responses r
              on r.survey_id = v_survey.id and r.answers -> q.key is not null
           where q.value ->> 'type' = 'text'
           group by q.key
        ) t
    )
  );
end;
$$;

revoke all on function public.my_survey() from public, anon;
revoke all on function public.submit_survey(text, jsonb) from public, anon;
revoke all on function public.survey_results(text) from public, anon;
grant execute on function public.my_survey() to authenticated;
grant execute on function public.submit_survey(text, jsonb) to authenticated;
grant execute on function public.survey_results(text) to authenticated;

notify pgrst, 'reload schema';

commit;

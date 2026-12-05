-- Migración 019: pagos sin plan asignado y enlace retroactivo al completar planes.
-- Ejecutar después de 015 y 016. Se puede correr más de una vez.
--
-- 1. register_payment_idempotent: si el alumno todavía no tiene ningún plan cargado,
--    permite registrar pagos o abonos de mensualidad sin crear membresía (membership_id
--    queda null). Cuando sí tiene plan, conserva exactamente la misma lógica de cuotas,
--    abonos y vencimientos de la 015.
-- 2. assign_student_plan_period: al asignar el plan de un alumno en «Completar datos»,
--    crea o actualiza la mensualidad del período, enlaza los pagos sueltos de ese mes
--    (membership_id is null) y recalcula si la mensualidad ya quedó cubierta ('active')
--    o sigue pendiente ('past_due'). Soporta marcar el mes como promo alumno nuevo.
-- 3. open_month_memberships: si un alumno ya tenía pagos adelantados en el mes que se
--    abre, los enlaza a la nueva membresía y la marca 'active' si ya cubren la cuota.

begin;

-- 1. Registrar pago o abono (con o sin plan previo) ----------------------------------
create or replace function public.register_payment_idempotent(
  p_student_id uuid,
  p_period text,
  p_amount numeric,
  p_payment_method text default 'transferencia',
  p_receipt_number text default null,
  p_notes text default null,
  p_idempotency_key text default null
)
returns table (
  id uuid,
  student_id uuid,
  period text,
  amount numeric,
  payment_method text,
  receipt_number text,
  notes text,
  recorded_at timestamptz,
  is_duplicate boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing record;
  v_effective_method text;
  v_membership_id uuid;
  v_price numeric;
  v_paid numeric;
  v_balance numeric;
  v_plan_name text;
  v_plan_price numeric;
  v_start date;
  v_new_id uuid;
  v_recorded_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'No autenticado: se requiere inicio de sesión.' using errcode = '28000';
  end if;
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo administración puede registrar pagos.' using errcode = '42501';
  end if;
  if p_period is null or p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Período no válido (debe ser formato AAAA-MM): %', p_period using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El monto del pago debe ser mayor que cero.' using errcode = '22023';
  end if;
  if round(p_amount, 2) <> p_amount then
    raise exception 'El monto puede tener como máximo dos decimales.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_student_id) then
    raise exception 'Alumno no encontrado.' using errcode = 'P0002';
  end if;

  v_effective_method := coalesce(nullif(trim(p_payment_method), ''), 'transferencia');
  v_start := to_date(p_period || '-01', 'YYYY-MM-DD');

  -- Reintento del mismo pago (misma clave): devuelve el original si los datos coinciden.
  if p_idempotency_key is not null then
    select p.id, p.student_id, p.period, p.amount, p.payment_method, p.receipt_number, p.notes, p.recorded_at
    into v_existing
    from public.payments p
    where p.idempotency_key = p_idempotency_key
    limit 1;

    if v_existing.id is not null then
      if v_existing.student_id = p_student_id
         and v_existing.period = p_period
         and v_existing.amount = p_amount
         and v_existing.payment_method = v_effective_method
         and coalesce(v_existing.notes, '') = coalesce(p_notes, '')
         and (p_receipt_number is null or coalesce(v_existing.receipt_number, '') = p_receipt_number) then
        return query select v_existing.id, v_existing.student_id, v_existing.period, v_existing.amount,
          v_existing.payment_method, v_existing.receipt_number, v_existing.notes, v_existing.recorded_at, true;
        return;
      end if;
      raise exception 'Este pago ya se había registrado con otros datos (alumno, mes, monto o método). Revisa los pagos del alumno antes de volver a intentarlo.'
        using errcode = '22023';
    end if;
  end if;

  -- Buscar mensualidad del mes, bloqueada para concurrencia.
  select m.id, m.price into v_membership_id, v_price
  from public.memberships m
  where m.student_id = p_student_id
    and (m.period = p_period or (m.period is null and to_char(m.start_date, 'YYYY-MM') = p_period))
    and m.status <> 'cancelled'
  order by m.created_at desc
  limit 1
  for update;

  if v_membership_id is null then
    perform pg_advisory_xact_lock(hashtext('inmotion-month:' || p_student_id::text || ':' || p_period));
    select m.id, m.price into v_membership_id, v_price
    from public.memberships m
    where m.student_id = p_student_id
      and (m.period = p_period or (m.period is null and to_char(m.start_date, 'YYYY-MM') = p_period))
      and m.status <> 'cancelled'
    order by m.created_at desc
    limit 1
    for update;
  end if;

  -- Revisar de nuevo la clave de idempotencia ya con el mes bloqueado.
  if p_idempotency_key is not null then
    select p.id, p.student_id, p.period, p.amount, p.payment_method, p.receipt_number, p.notes, p.recorded_at
    into v_existing
    from public.payments p
    where p.idempotency_key = p_idempotency_key
    limit 1;
    if v_existing.id is not null then
      if v_existing.student_id = p_student_id and v_existing.period = p_period and v_existing.amount = p_amount
         and v_existing.payment_method = v_effective_method and coalesce(v_existing.notes, '') = coalesce(p_notes, '')
         and (p_receipt_number is null or coalesce(v_existing.receipt_number, '') = p_receipt_number) then
        return query select v_existing.id, v_existing.student_id, v_existing.period, v_existing.amount,
          v_existing.payment_method, v_existing.receipt_number, v_existing.notes, v_existing.recorded_at, true;
        return;
      end if;
      raise exception 'Este pago ya se había registrado con otros datos (alumno, mes, monto o método). Revisa los pagos del alumno antes de volver a intentarlo.'
        using errcode = '22023';
    end if;
  end if;

  -- Si no hay mensualidad del mes, intenta abrirla con el último plan conocido del alumno.
  -- Si el alumno todavía no tiene ningún plan, el pago se guarda igual sin membresía.
  if v_membership_id is null then
    select m.plan_name, m.price into v_plan_name, v_plan_price
    from public.memberships m
    where m.student_id = p_student_id and m.status <> 'cancelled'
    order by (coalesce(m.period, to_char(m.start_date, 'YYYY-MM')) <= p_period) desc,
             coalesce(m.period, to_char(m.start_date, 'YYYY-MM')) desc,
             m.created_at desc
    limit 1;

    if v_plan_name is not null then
      select pp.price into v_price from public.pass_plans pp where pp.plan_name = v_plan_name;
      v_price := coalesce(v_price, v_plan_price);

      if v_price is not null and v_price > 0 then
        insert into public.memberships (student_id, plan_name, price, status, start_date, end_date, period, due_date)
        values (p_student_id, v_plan_name, v_price, 'past_due', v_start,
                (v_start + interval '1 month' - interval '1 day')::date, p_period, v_start + 4)
        returning memberships.id into v_membership_id;
      end if;
    end if;
  end if;

  if v_membership_id is not null and (v_price is null or v_price <= 0) then
    raise exception 'La mensualidad de este mes no tiene cuota definida. Revisa el plan del alumno en «Completar datos».'
      using errcode = '22023';
  end if;

  select coalesce(sum(p.amount), 0) into v_paid
  from public.payments p
  where p.student_id = p_student_id and p.period = p_period and p.concept = 'mensualidad';

  if v_membership_id is not null then
    v_balance := v_price - v_paid;
    if v_balance <= 0 then
      raise exception 'La mensualidad de este mes ya está pagada completa.' using errcode = '22023';
    end if;
    if p_amount > v_balance then
      raise exception 'El saldo de este mes es Q %. Registra hasta ese monto; lo que sobre va en otro mes o en otro concepto.',
        to_char(v_balance, 'FM999999990.00') using errcode = '22023';
    end if;
  end if;

  begin
    insert into public.payments (
      student_id, membership_id, period, amount, payment_method, receipt_number, notes,
      idempotency_key, recorded_by, recorded_at, concept
    )
    values (
      p_student_id, v_membership_id, p_period, p_amount, v_effective_method, p_receipt_number, p_notes,
      p_idempotency_key, public.current_profile_id(), now(), 'mensualidad'
    )
    returning payments.id, payments.recorded_at into v_new_id, v_recorded_at;
  exception when unique_violation then
    select p.id, p.student_id, p.period, p.amount, p.payment_method, p.receipt_number, p.notes, p.recorded_at
    into v_existing
    from public.payments p
    where p.idempotency_key = p_idempotency_key
    limit 1;
    if v_existing.id is not null and v_existing.student_id = p_student_id and v_existing.period = p_period
       and v_existing.amount = p_amount and v_existing.payment_method = v_effective_method
       and coalesce(v_existing.notes, '') = coalesce(p_notes, '') then
      return query select v_existing.id, v_existing.student_id, v_existing.period, v_existing.amount,
        v_existing.payment_method, v_existing.receipt_number, v_existing.notes, v_existing.recorded_at, true;
      return;
    end if;
    raise exception 'Este pago ya se había registrado con otros datos (alumno, mes, monto o método). Revisa los pagos del alumno antes de volver a intentarlo.'
      using errcode = '22023';
  end;

  if v_membership_id is not null and v_price is not null and v_paid + p_amount >= v_price then
    update public.memberships m set status = 'active'
    where m.id = v_membership_id and m.status = 'past_due';
  end if;

  return query select v_new_id, p_student_id, p_period, p_amount, v_effective_method,
    p_receipt_number, p_notes, v_recorded_at, false;
end;
$$;

revoke all on function public.register_payment_idempotent(uuid, text, numeric, text, text, text, text) from public, anon;
grant execute on function public.register_payment_idempotent(uuid, text, numeric, text, text, text, text) to authenticated;

-- 2. Asignar plan retroactivamente y enlazar pagos sueltos ------------------------------
create or replace function public.assign_student_plan_period(
  p_student_id uuid,
  p_period text,
  p_plan_name text,
  p_plan_price numeric default null,
  p_is_promo boolean default false
)
returns public.memberships
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_canonical_plan text;
  v_catalog_price numeric;
  v_effective_price numeric;
  v_start date;
  v_end date;
  v_paid numeric;
  v_status public.membership_status;
  v_mem public.memberships%rowtype;
  v_has_linked_payment boolean;
begin
  if auth.uid() is null then
    raise exception 'No autenticado: se requiere inicio de sesión.' using errcode = '28000';
  end if;
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo administración puede asignar planes.' using errcode = '42501';
  end if;
  if p_period is null or p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Período no válido (debe ser formato AAAA-MM): %', p_period using errcode = '22023';
  end if;
  if p_plan_name is null or trim(p_plan_name) = '' then
    raise exception 'El nombre del plan es obligatorio.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_student_id) then
    raise exception 'Alumno no encontrado.' using errcode = 'P0002';
  end if;

  select pp.plan_name, pp.price into v_canonical_plan, v_catalog_price
  from public.pass_plans pp
  where lower(pp.plan_name) = lower(trim(p_plan_name))
  limit 1;

  v_canonical_plan := coalesce(v_canonical_plan, trim(p_plan_name));
  v_effective_price := case
    when p_is_promo then coalesce(p_plan_price, 250)
    else coalesce(v_catalog_price, p_plan_price)
  end;

  if v_effective_price is null or v_effective_price <= 0 then
    raise exception 'El plan % no tiene cuota válida.', v_canonical_plan using errcode = '22023';
  end if;

  if p_is_promo and exists (
    select 1 from public.payments p
    where p.student_id = p_student_id and p.concept = 'mensualidad' and p.period <> p_period
  ) then
    raise exception 'La promoción de alumno nuevo es solo para quien no ha pagado otros meses.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('inmotion-month:' || p_student_id::text || ':' || p_period));

  v_start := to_date(p_period || '-01', 'YYYY-MM-DD');
  v_end := (v_start + interval '1 month' - interval '1 day')::date;

  select coalesce(sum(p.amount), 0) into v_paid
  from public.payments p
  where p.student_id = p_student_id and p.period = p_period and p.concept = 'mensualidad';

  v_status := case when v_paid >= v_effective_price then 'active'::public.membership_status else 'past_due'::public.membership_status end;

  select * into v_mem
  from public.memberships m
  where m.student_id = p_student_id
    and (m.period = p_period or (m.period is null and to_char(m.start_date, 'YYYY-MM') = p_period))
    and m.status <> 'cancelled'
  order by m.created_at desc
  limit 1
  for update;

  if v_mem.id is null then
    insert into public.memberships (student_id, plan_name, price, status, start_date, end_date, period, due_date)
    values (p_student_id, v_canonical_plan, v_effective_price, v_status, v_start, v_end, p_period, v_start + 4)
    returning * into v_mem;
  elsif v_mem.plan_name = v_canonical_plan and v_mem.price = v_effective_price then
    if v_mem.status is distinct from v_status and v_mem.status <> 'cancelled' then
      update public.memberships set status = v_status where id = v_mem.id returning * into v_mem;
    end if;
  else
    select exists (
      select 1 from public.payments p
      where p.student_id = p_student_id and p.period = p_period and p.concept = 'mensualidad' and p.membership_id = v_mem.id
    ) into v_has_linked_payment;

    if v_has_linked_payment and not (p_is_promo and v_mem.plan_name = v_canonical_plan) then
      raise exception 'Ya tiene registrado el pago de % con %. El cambio de plan se aplica desde el mes siguiente.', p_period, v_mem.plan_name
        using errcode = '22023';
    end if;

    update public.memberships
    set plan_name = v_canonical_plan,
        price = v_effective_price,
        status = v_status
    where id = v_mem.id
    returning * into v_mem;
  end if;

  -- Enlazar pagos sueltos del mismo mes que se registraron antes de asignar el plan.
  update public.payments
  set membership_id = v_mem.id
  where student_id = p_student_id
    and period = p_period
    and concept = 'mensualidad'
    and membership_id is null;

  return v_mem;
end;
$$;

revoke all on function public.assign_student_plan_period(uuid, text, text, numeric, boolean) from public, anon;
grant execute on function public.assign_student_plan_period(uuid, text, text, numeric, boolean) to authenticated;

-- 3. Abrir cobros del mes: respetar y enlazar pagos adelantados sin plan -------------
create or replace function public.open_month_memberships(p_period text, p_due_day int default 5)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_start date;
  v_end date;
  v_due date;
  v_count int;
begin
  if auth.uid() is null then
    raise exception 'No autenticado: se requiere inicio de sesión.' using errcode = '28000';
  end if;
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo administración puede abrir los cobros del mes.' using errcode = '42501';
  end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Período no válido (debe ser formato AAAA-MM): %', p_period using errcode = '22007';
  end if;
  if p_due_day is null or p_due_day < 1 or p_due_day > 28 then
    raise exception 'El día de corte debe estar entre 1 y 28.' using errcode = '22023';
  end if;

  v_start := to_date(p_period || '-01', 'YYYY-MM-DD');
  v_end := (v_start + interval '1 month' - interval '1 day')::date;
  v_due := v_start + (p_due_day - 1);

  update public.memberships m set due_date = v_due
  where m.period = p_period and m.due_date is null and m.status <> 'cancelled';

  with last_plan as (
    select distinct on (m.student_id) m.student_id, m.plan_name, m.price
    from public.memberships m
    join public.profiles pr on pr.id = m.student_id and pr.role = 'student'
    join public.cards c on c.student_id = m.student_id and c.is_active
    where m.status <> 'cancelled'
      and coalesce(m.period, to_char(m.start_date, 'YYYY-MM')) < p_period
    order by m.student_id, coalesce(m.period, to_char(m.start_date, 'YYYY-MM')) desc, m.created_at desc
  ), inserted as (
    insert into public.memberships (student_id, plan_name, price, status, start_date, end_date, period, due_date)
    select lp.student_id,
           lp.plan_name,
           coalesce(pp.price, lp.price),
           case
             when coalesce((
               select sum(p.amount) from public.payments p
               where p.student_id = lp.student_id and p.period = p_period and p.concept = 'mensualidad'
             ), 0) >= coalesce(pp.price, lp.price)
             then 'active'::public.membership_status
             else 'past_due'::public.membership_status
           end,
           v_start,
           v_end,
           p_period,
           v_due
    from last_plan lp
    left join public.pass_plans pp on pp.plan_name = lp.plan_name
    where not exists (
      select 1 from public.memberships m2
      where m2.student_id = lp.student_id and m2.period = p_period and m2.status <> 'cancelled'
    )
    returning id, student_id
  )
  select count(*) into v_count from inserted;

  -- Enlazar pagos que se hubieran registrado antes de abrir el mes.
  update public.payments p
  set membership_id = m.id
  from public.memberships m
  where p.student_id = m.student_id
    and p.period = p_period
    and p.concept = 'mensualidad'
    and p.membership_id is null
    and m.period = p_period
    and m.status <> 'cancelled';

  return v_count;
end;
$$;

revoke all on function public.open_month_memberships(text, int) from public, anon;
grant execute on function public.open_month_memberships(text, int) to authenticated;

commit;

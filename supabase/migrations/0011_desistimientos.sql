-- Desistimientos presentados en la web (/desistir), 22-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0010_devoluciones.sql
-- y ANTES de publicar la página. Añade una tabla, unas funciones y una tarea
-- programada; no cambia ni borra datos que ya existan.
--
-- Por qué: desde el 25-ene-2027, quien vende a consumidores por internet tiene
-- que dejar desistir en la propia web y mandar un acuse de recibo con el
-- contenido, la fecha y la hora (artículo 106 bis del Real Decreto Legislativo
-- 1/2007). Aquí queda la declaración con la hora en que llegó.
--
-- Cómo funciona:
--  1. functions/api/desistir.ts apunta la declaración y manda dos correos con
--     Resend: el acuse al comprador y el aviso al titular de la web.
--  2. Si un correo falla, cada 15 minutos la base vuelve a llamar a la web
--     (functions/api/desistir/pendientes.ts) con un vale de un solo uso, durante
--     23 horas: Resend recuerda 24 lo ya enviado, así no se repite ninguno.
--
-- Nada de esto devuelve dinero ni cancela planes: lo hace el titular en Stripe.
-- Desde la web (anon o authenticated) no se puede leer ni escribir nada.

create table if not exists public.withdrawals (
  -- La pone el navegador: si la petición se repite, no se apunta dos veces.
  id uuid primary key,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  contract text not null check (contract in ('pro', 'proPlanos', 'packs')),
  -- Día de la compra, si lo recuerda.
  purchased_on date,
  -- Correo de la cuenta con la que compró y correo al que va el acuse.
  account_email text not null check (char_length(account_email) between 3 and 254),
  receipt_email text not null check (char_length(receipt_email) between 3 and 254),
  -- Huella de la IP del día, para frenar abusos. Se borra al día siguiente.
  ip_hash text check (ip_hash is null or length(ip_hash) <= 64),
  -- Cuándo habían salido los dos correos (null = falta alguno).
  emailed_at timestamptz
);

create index if not exists withdrawals_created_idx on public.withdrawals (created_at);
create index if not exists withdrawals_pending_idx on public.withdrawals (created_at) where emailed_at is null;

alter table public.withdrawals enable row level security;
revoke all on public.withdrawals from anon, authenticated;

-- Una declaración tal como la usa la web.
create or replace function public.withdrawal_json(w public.withdrawals)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', w.id,
    'submittedAt', to_char(w.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'name', w.name,
    'contract', w.contract,
    'purchasedOn', to_char(w.purchased_on, 'YYYY-MM-DD'),
    'accountEmail', w.account_email,
    'receiptEmail', w.receipt_email
  );
$$;

revoke execute on function public.withdrawal_json(public.withdrawals) from public, anon, authenticated;

-- Apunta una declaración. Solo el servidor. Devuelve {ok: true, withdrawal} o
-- {ok: false, reason: 'muchos'}. Repetir la misma petición devuelve la primera.
create or replace function public.withdrawal_add(
  p_id uuid,
  p_name text,
  p_contract text,
  p_purchased_on date,
  p_account_email text,
  p_receipt_email text,
  p_ip_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.withdrawals%rowtype;
begin
  select * into v_row from public.withdrawals where id = p_id;
  if found then
    return jsonb_build_object('ok', true, 'withdrawal', public.withdrawal_json(v_row));
  end if;
  -- Cada declaración manda un correo a la dirección que se escriba: como mucho
  -- 10 al día desde el mismo sitio y 5 al día al mismo correo.
  if p_ip_hash is not null and (
    select count(*) from public.withdrawals
     where ip_hash = p_ip_hash and created_at > now() - interval '1 day'
  ) >= 10 then
    return jsonb_build_object('ok', false, 'reason', 'muchos');
  end if;
  if (
    select count(*) from public.withdrawals
     where receipt_email = p_receipt_email and created_at > now() - interval '1 day'
  ) >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'muchos');
  end if;
  insert into public.withdrawals (id, name, contract, purchased_on, account_email, receipt_email, ip_hash)
  values (p_id, p_name, p_contract, p_purchased_on, p_account_email, p_receipt_email, p_ip_hash)
  on conflict (id) do nothing;
  select * into v_row from public.withdrawals where id = p_id;
  return jsonb_build_object('ok', true, 'withdrawal', public.withdrawal_json(v_row));
end;
$$;

revoke execute on function public.withdrawal_add(uuid, text, text, date, text, text, text) from public, anon, authenticated;
grant execute on function public.withdrawal_add(uuid, text, text, date, text, text, text) to service_role;

-- Declaraciones con algún correo sin salir. Solo el servidor.
create or replace function public.withdrawals_pending()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(public.withdrawal_json(w) order by w.created_at), '[]'::jsonb)
    from public.withdrawals w
   where w.id in (
      select id from public.withdrawals
       where emailed_at is null
         and created_at < now() - interval '3 minutes'
         and created_at > now() - interval '23 hours'
       order by created_at
       limit 15
   );
$$;

revoke execute on function public.withdrawals_pending() from public, anon, authenticated;
grant execute on function public.withdrawals_pending() to service_role;

-- Apunta que ya han salido los dos correos de una declaración. Solo el servidor.
create or replace function public.withdrawal_emailed(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.withdrawals set emailed_at = now() where id = p_id and emailed_at is null;
  return found;
end;
$$;

revoke execute on function public.withdrawal_emailed(uuid) from public, anon, authenticated;
grant execute on function public.withdrawal_emailed(uuid) to service_role;

insert into public.app_config (key, value)
values ('desistir_url', 'https://instalacalc.es/api/desistir/pendientes')
on conflict (key) do nothing;

-- Limpia lo viejo y, si queda algún correo por salir, llama a la web con un vale.
create or replace function public.withdrawals_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token uuid := gen_random_uuid();
  v_url text;
begin
  update public.withdrawals set ip_hash = null
   where ip_hash is not null and created_at < now() - interval '1 day';
  -- Igual que los registros de cobro: 6 años.
  delete from public.withdrawals where created_at < now() - interval '6 years';

  if public.withdrawals_pending() = '[]'::jsonb then
    return;
  end if;
  select value into v_url from public.app_config where key = 'desistir_url';
  if v_url is null or v_url = '' then
    return;
  end if;
  insert into public.cron_tickets (token) values (v_token);
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('ticket', v_token),
    timeout_milliseconds := 60000
  );
end;
$$;

revoke execute on function public.withdrawals_tick() from public, anon, authenticated;

select cron.schedule('instalacalc-desistimientos', '*/15 * * * *', 'select public.withdrawals_tick()');

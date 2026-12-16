-- Avisos de la agenda por correo (Pro y Pro con planos).
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0005_datos_de_la_cuenta.sql.
--
-- Cómo funciona:
--  1. La web apunta en `reminders` qué hay que avisar y qué día (una inspección
--     que se acerca, un plazo para corregir defectos, las citas de un día). Las
--     fechas las calcula la web con las mismas reglas que enseña la agenda.
--  2. Cada mañana, una tarea programada (pg_cron) mira si hay avisos de hoy. Si
--     los hay, deja un vale de un solo uso en `cron_tickets` y llama a la web
--     (functions/api/avisos/enviar.ts) con ese vale.
--  3. La web comprueba el vale, lee los avisos pendientes, manda un correo por
--     persona y los marca como enviados.
--
-- El vale hace de contraseña que nadie tiene que guardar: se crea en cada
-- llamada, vale 10 minutos y una sola vez. Así nadie de fuera puede hacer que
-- se manden correos.
--
-- Seguridad: las tablas no se pueden leer ni escribir directamente. El usuario
-- solo puede cambiar SUS avisos con `reminders_sync`; leerlos y marcarlos como
-- enviados solo puede el servidor (clave secreta).

create table if not exists public.reminders (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Clave estable del aviso: instalación o día, fecha y antelación.
  key text not null check (key ~ '^[A-Za-z0-9_.:-]{1,120}$'),
  -- Día en que hay que mandarlo.
  send_on date not null,
  kind text not null check (kind in ('inspeccion', 'subsanar', 'cita')),
  title text not null check (char_length(title) between 1 and 200),
  detail text not null default '' check (char_length(detail) <= 500),
  sent_at timestamptz,
  -- true si se pasó la fecha sin poder mandarlo (no se manda con retraso de más de 3 días).
  skipped boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);

create index if not exists reminders_pending on public.reminders (send_on) where sent_at is null;

alter table public.reminders enable row level security;
revoke all on public.reminders from anon, authenticated;

-- Hoy, en hora de Madrid.
create or replace function public.madrid_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Europe/Madrid')::date;
$$;

revoke execute on function public.madrid_today() from public, anon, authenticated;

-- La web manda la lista completa de avisos pendientes de la cuenta: se añaden
-- los nuevos, se cambian los que han cambiado y se quitan los que ya no están.
-- Los ya enviados no se tocan (no se repiten). Una lista vacía los quita todos
-- (así se desactivan los avisos, con cualquier plan).
-- Devuelve {ok:true, count} o {ok:false, reason:'plan'}.
create or replace function public.reminders_sync(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Lista de avisos no válida';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count > 1000 then
    raise exception 'Demasiados avisos';
  end if;

  perform 1 from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'No hay perfil para esta cuenta';
  end if;
  if v_count > 0 and not (public.account_limits(v_uid) ->> 'pro')::boolean then
    return jsonb_build_object('ok', false, 'reason', 'plan');
  end if;

  delete from public.reminders r
   where r.user_id = v_uid
     and r.sent_at is null
     and not exists (select 1 from jsonb_array_elements(p_items) item where item ->> 'key' = r.key);

  insert into public.reminders as r (user_id, key, send_on, kind, title, detail)
  -- Si una clave viniera repetida, vale la primera.
  select distinct on (item ->> 'key')
         v_uid,
         item ->> 'key',
         (item ->> 'send_on')::date,
         item ->> 'kind',
         left(item ->> 'title', 200),
         left(coalesce(item ->> 'detail', ''), 500)
    from jsonb_array_elements(p_items) item
   order by item ->> 'key'
  on conflict (user_id, key) do update
    set send_on = excluded.send_on, kind = excluded.kind, title = excluded.title, detail = excluded.detail
    where r.sent_at is null;

  return jsonb_build_object('ok', true, 'count', v_count);
end;
$$;

revoke execute on function public.reminders_sync(jsonb) from public, anon;
grant execute on function public.reminders_sync(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Solo para el servidor (functions/api/avisos/enviar.ts, con la clave secreta)
-- ---------------------------------------------------------------------------

create table if not exists public.cron_tickets (
  token uuid primary key,
  created_at timestamptz not null default now()
);

alter table public.cron_tickets enable row level security;
revoke all on public.cron_tickets from anon, authenticated;

-- Ajustes del servidor (a qué dirección llama la tarea programada).
create table if not exists public.app_config (
  key text primary key,
  value text not null
);

alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

insert into public.app_config (key, value)
values ('avisos_url', 'https://instalacalc.es/api/avisos/enviar')
on conflict (key) do nothing;

-- Gasta un vale: true si existía y era reciente. Un vale solo sirve una vez.
create or replace function public.take_cron_ticket(p_token uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.cron_tickets where token = p_token and created_at > now() - interval '10 minutes';
  return found;
end;
$$;

revoke execute on function public.take_cron_ticket(uuid) from public, anon, authenticated;
grant execute on function public.take_cron_ticket(uuid) to service_role;

-- Avisos que toca mandar hoy (o de los 3 últimos días, si un día falló el envío),
-- solo de cuentas con Pro y con el correo confirmado.
create or replace function public.due_reminders()
returns table (user_id uuid, email text, key text, send_on date, kind text, title text, detail text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.user_id, u.email::text, r.key, r.send_on, r.kind, r.title, r.detail
    from public.reminders r
    join public.profiles p on p.id = r.user_id and p.plan in ('pro', 'proPlanos')
    join auth.users u on u.id = r.user_id and u.email_confirmed_at is not null
   where r.sent_at is null
     and r.send_on <= public.madrid_today()
     and r.send_on >= public.madrid_today() - 3
   order by r.user_id, r.send_on, r.key
   limit 5000;
$$;

revoke execute on function public.due_reminders() from public, anon, authenticated;
grant execute on function public.due_reminders() to service_role;

-- Marca como enviados los avisos de la lista [{user_id, key}]. Devuelve cuántos.
create or replace function public.mark_reminders_sent(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.reminders r
     set sent_at = now()
    from jsonb_to_recordset(p_items) as item(user_id uuid, key text)
   where r.user_id = item.user_id and r.key = item.key and r.sent_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.mark_reminders_sent(jsonb) from public, anon, authenticated;
grant execute on function public.mark_reminders_sent(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Tarea de cada mañana
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Limpia lo viejo y, si hay avisos de hoy, llama a la web con un vale nuevo.
create or replace function public.send_due_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token uuid := gen_random_uuid();
  v_url text;
begin
  delete from public.cron_tickets where created_at < now() - interval '1 day';
  -- Lo que no se pudo mandar en 3 días ya no se manda.
  update public.reminders set sent_at = now(), skipped = true
   where sent_at is null and send_on < public.madrid_today() - 3;
  delete from public.reminders where sent_at < now() - interval '400 days';
  -- Los borrados se recuerdan 180 días para que todos los aparatos se enteren.
  delete from public.user_docs where deleted and updated_at < now() - interval '180 days';

  if not exists (select 1 from public.due_reminders()) then
    return;
  end if;
  select value into v_url from public.app_config where key = 'avisos_url';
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

revoke execute on function public.send_due_reminders() from public, anon, authenticated;

-- Todos los días a las 05:15 UTC (06:15 en invierno y 07:15 en verano, hora de Madrid).
select cron.schedule('instalacalc-avisos-por-correo', '15 5 * * *', 'select public.send_due_reminders()');

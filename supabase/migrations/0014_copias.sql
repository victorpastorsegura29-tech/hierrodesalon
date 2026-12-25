-- Copia de seguridad diaria y panel del titular, 25-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0013_medida.sql.
-- ANTES de ejecutarla, en Cloudflare Pages tiene que estar el almacén KV
-- enlazado con el nombre COPIAS (creado con jurisdicción de la Unión Europea) y
-- publicada functions/api/diaria.ts.
-- No borra datos: añade una tabla, sus funciones y una tarea diaria.
--
-- Cada noche la base llama a la web con un vale de un solo uso; la web pide la
-- copia con la clave secreta y la guarda en Cloudflare, fuera de Supabase, donde
-- se borra sola a los 30 días. Cómo recuperarla: scripts/copias/LEEME.md.

create table if not exists public.backups (
  day date primary key,
  key text not null,
  bytes integer not null check (bytes > 0),
  created_at timestamptz not null default now()
);

alter table public.backups enable row level security;
revoke all on public.backups from anon, authenticated;

-- Todo lo que haría falta para volver a levantar las cuentas. De los usuarios
-- NO va la contraseña (ni cifrada): tras una recuperación, cada uno pone una
-- nueva con «He olvidado mi contraseña». Tampoco van los vales, los avisos de
-- fallos, las sumas de uso ni las huellas de IP: no hacen falta.
-- Es json y no jsonb para que «completa» salga la última: si falta, la copia está cortada.
create or replace function public.backup_snapshot()
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object(
    'formato', 1,
    'hecha', now(),
    'usuarios', (
      select coalesce(json_agg(json_build_object(
        'id', u.id, 'email', u.email, 'email_confirmed_at', u.email_confirmed_at, 'created_at', u.created_at,
        'raw_app_meta_data', u.raw_app_meta_data, 'raw_user_meta_data', u.raw_user_meta_data
      ) order by u.created_at, u.id), '[]'::json) from auth.users u
    ),
    'identidades', (
      select coalesce(json_agg(json_build_object(
        'id', i.id, 'user_id', i.user_id, 'provider', i.provider, 'provider_id', i.provider_id,
        'identity_data', i.identity_data, 'created_at', i.created_at
      ) order by i.created_at, i.id), '[]'::json) from auth.identities i
    ),
    'tablas', json_build_object(
      'profiles', (select coalesce(json_agg(t order by t.created_at, t.id), '[]'::json) from public.profiles t),
      'admins', (select coalesce(json_agg(t order by t.email), '[]'::json) from public.admins t),
      'app_config', (select coalesce(json_agg(t order by t.key), '[]'::json) from public.app_config t),
      'pack_purchases', (select coalesce(json_agg(t order by t.created_at, t.stripe_session_id), '[]'::json) from public.pack_purchases t),
      'document_uses', (select coalesce(json_agg(t order by t.user_id, t.doc_key), '[]'::json) from public.document_uses t),
      'plan_uses', (select coalesce(json_agg(t order by t.user_id, t.plan_key), '[]'::json) from public.plan_uses t),
      'user_docs', (select coalesce(json_agg(t order by t.user_id, t.kind, t.id), '[]'::json) from public.user_docs t),
      'reminders', (select coalesce(json_agg(t order by t.user_id, t.key), '[]'::json) from public.reminders t),
      'report_checks', (
        select coalesce(json_agg(json_build_object(
          'code', t.code, 'created_at', t.created_at, 'user_id', t.user_id, 'issuer', t.issuer, 'summary', t.summary
        ) order by t.code), '[]'::json) from public.report_checks t
      ),
      'withdrawals', (
        select coalesce(json_agg(json_build_object(
          'id', t.id, 'created_at', t.created_at, 'name', t.name, 'contract', t.contract, 'purchased_on', t.purchased_on,
          'account_email', t.account_email, 'receipt_email', t.receipt_email, 'emailed_at', t.emailed_at
        ) order by t.created_at, t.id), '[]'::json) from public.withdrawals t
      )
    ),
    'completa', true
  );
$$;

revoke execute on function public.backup_snapshot() from public, anon, authenticated;
grant execute on function public.backup_snapshot() to service_role;

-- Apunta que la copia de hoy está guardada.
create or replace function public.backup_done(p_key text, p_bytes integer)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.backups (day, key, bytes) values (public.madrid_today(), p_key, p_bytes)
  on conflict (day) do update set key = excluded.key, bytes = excluded.bytes, created_at = now();
$$;

revoke execute on function public.backup_done(text, integer) from public, anon, authenticated;
grant execute on function public.backup_done(text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Tarea de cada noche: limpia lo viejo y llama a la web con un vale nuevo
-- ---------------------------------------------------------------------------

insert into public.app_config (key, value)
values ('diaria_url', 'https://instalacalc.es/api/diaria')
on conflict (key) do nothing;

create or replace function public.daily_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token uuid := gen_random_uuid();
  v_url text;
begin
  delete from public.usage_counts where day < public.madrid_today() - 400;
  delete from public.client_errors where last_seen < now() - interval '90 days';
  delete from public.backups where day < public.madrid_today() - 60;

  select value into v_url from public.app_config where key = 'diaria_url';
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

revoke execute on function public.daily_tick() from public, anon, authenticated;

-- Todos los días a las 02:40 UTC (03:40 en invierno y 04:40 en verano, hora de Madrid).
select cron.schedule('instalacalc-diaria', '40 2 * * *', 'select public.daily_tick()');

-- ---------------------------------------------------------------------------
-- Panel del titular (Tu cuenta, solo administradores)
-- ---------------------------------------------------------------------------

create or replace function public.admin_stats(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 400);
  v_from date := public.madrid_today() - (v_days - 1);
  v_since timestamptz := v_from::timestamp at time zone 'Europe/Madrid';
begin
  if not public.is_admin() then
    raise exception 'Solo para administradores';
  end if;
  return jsonb_build_object(
    'days', v_days,
    'from', v_from,
    'usage', (
      select coalesce(jsonb_agg(jsonb_build_object('event', t.event, 'path', t.path, 'hits', t.hits) order by t.hits desc, t.event, t.path), '[]'::jsonb)
        from (
          select u.event, u.path, sum(u.hits)::integer as hits
            from public.usage_counts u where u.day >= v_from
           group by u.event, u.path order by 3 desc limit 300
        ) t
    ),
    -- Las cuentas y compras de los administradores no cuentan: son pruebas.
    'accounts', (
      select count(*) from public.profiles p
       where p.created_at >= v_since and not exists (select 1 from public.admins a where a.email = lower(p.email))
    ),
    'packs', (
      select count(*) from public.pack_purchases k join public.profiles p on p.id = k.user_id
       where k.created_at >= v_since and not exists (select 1 from public.admins a where a.email = lower(p.email))
    ),
    'subscribers', (
      select count(*) from public.profiles p
       where p.plan in ('pro', 'proPlanos') and p.plan_status is distinct from 'regalo'
         and not exists (select 1 from public.admins a where a.email = lower(p.email))
    ),
    'errors', (
      select coalesce(jsonb_agg(to_jsonb(t) order by t.last_seen desc), '[]'::jsonb)
        from (
          select e.fingerprint, e.kind, e.name, e.message, e.path, e.place, e.build, e.browser, e.hits, e.first_seen, e.last_seen
            from public.client_errors e where e.last_seen >= v_since order by e.last_seen desc limit 30
        ) t
    ),
    'backup', (
      select jsonb_build_object('day', b.day, 'bytes', b.bytes, 'created_at', b.created_at)
        from public.backups b order by b.day desc limit 1
    )
  );
end;
$$;

revoke execute on function public.admin_stats(integer) from public, anon;
grant execute on function public.admin_stats(integer) to authenticated;

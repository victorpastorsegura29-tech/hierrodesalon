-- Informes PDF de las calculadoras y arreglos de la revisión del 17-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0007_revision.sql.
-- Añade una tabla y unas funciones; no cambia ni borra datos que ya existan,
-- salvo poner al día el correo de los perfiles (punto 2).
--
-- 1. Código de verificación de los informes. Al descargar un informe, el
--    servidor de la web (functions/api/informes/registrar.ts, con la clave
--    secreta) guarda un resumen: calculadora, datos de entrada, resultado y
--    quién lo emite. NO se guardan el cliente, la dirección de la obra ni las
--    observaciones. /verificar enseña ese resumen a quien tenga el código.
--    Desde la web (anon o authenticated) no se puede leer ni escribir nada.
--    Se borran solos a los 5 años; la huella de la IP (solo para frenar
--    abusos), al día siguiente.
--
-- 2. El correo del perfil se pone al día cuando alguien cambia el de su
--    cuenta (lo usa «Dar un plan» del panel de administración).

-- ---------------------------------------------------------------------------
-- 1. Verificación de informes
-- ---------------------------------------------------------------------------

create table if not exists public.report_checks (
  -- Base32 de Crockford, 10 letras (lib/informes/verificacion.ts)
  code text primary key check (code ~ '^[0-9A-HJKMNP-TV-Z]{10}$'),
  created_at timestamptz not null default now(),
  -- Quien ha entrado al descargarlo (null si fue sin cuenta)
  user_id uuid references auth.users (id) on delete cascade,
  -- Nombre de la empresa tal como sale en el membrete
  issuer text check (issuer is null or length(issuer) <= 160),
  summary jsonb not null check (jsonb_typeof(summary) = 'object' and length(summary::text) <= 12000),
  -- Huella de la IP del día, para limitar cuántos se guardan seguidos
  ip_hash text check (ip_hash is null or length(ip_hash) <= 64)
);

create index if not exists report_checks_ip_idx on public.report_checks (ip_hash, created_at) where ip_hash is not null;
create index if not exists report_checks_created_idx on public.report_checks (created_at);

alter table public.report_checks enable row level security;
revoke all on public.report_checks from anon, authenticated;

-- Guarda un informe. Solo el servidor (service_role). Devuelve
-- {ok: true} o {ok: false, reason: 'duplicado' | 'muchos'}.
create or replace function public.report_check_add(
  p_code text,
  p_summary jsonb,
  p_issuer text,
  p_user_id uuid,
  p_ip_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Como mucho 60 informes por hora desde el mismo sitio, y 300 al día por cuenta
  if p_ip_hash is not null and (
    select count(*) from public.report_checks
     where ip_hash = p_ip_hash and created_at > now() - interval '1 hour'
  ) >= 60 then
    return jsonb_build_object('ok', false, 'reason', 'muchos');
  end if;
  if p_user_id is not null and (
    select count(*) from public.report_checks
     where user_id = p_user_id and created_at > now() - interval '1 day'
  ) >= 300 then
    return jsonb_build_object('ok', false, 'reason', 'muchos');
  end if;
  if p_user_id is not null and not exists (select 1 from auth.users where id = p_user_id) then
    p_user_id := null;
  end if;
  insert into public.report_checks (code, user_id, issuer, summary, ip_hash)
  values (p_code, p_user_id, nullif(trim(p_issuer), ''), p_summary, p_ip_hash)
  on conflict (code) do nothing;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'duplicado');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.report_check_add(text, jsonb, text, uuid, text) from public, anon, authenticated;
grant execute on function public.report_check_add(text, jsonb, text, uuid, text) to service_role;

-- Lo que enseña /verificar de un código (null si no existe). Solo el servidor.
create or replace function public.report_check_get(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'code', r.code,
    'createdAt', to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'issuer', r.issuer,
    'summary', r.summary
  )
    from public.report_checks r
   where r.code = p_code;
$$;

revoke execute on function public.report_check_get(text) from public, anon, authenticated;
grant execute on function public.report_check_get(text) to service_role;

-- Limpieza diaria: fuera las huellas de IP de más de un día y los informes de más de 5 años.
create or replace function public.report_checks_cleanup()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.report_checks set ip_hash = null
   where ip_hash is not null and created_at < now() - interval '1 day';
  delete from public.report_checks where created_at < now() - interval '5 years';
end;
$$;

revoke execute on function public.report_checks_cleanup() from public, anon, authenticated;

-- Todos los días a las 04:30 UTC.
select cron.schedule('instalacalc-informes-limpieza', '30 4 * * *', 'select public.report_checks_cleanup()');

-- ---------------------------------------------------------------------------
-- 2. Correo del perfil al día
-- ---------------------------------------------------------------------------

create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is not null and new.email is distinct from old.email then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end;
$$;

revoke execute on function public.handle_user_email_change() from public, anon, authenticated;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.handle_user_email_change();

-- Los que ya cambiaron de correo antes de esto
update public.profiles p
   set email = u.email
  from auth.users u
 where u.id = p.id
   and u.email is not null
   and p.email is distinct from u.email;

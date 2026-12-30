-- Registro de uso y de errores de la web, 25-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0012_documento_con_logo.sql.
-- No borra datos: añade dos tablas y sus funciones.
--
-- Solo se guardan sumas por día («el 25 de diciembre, 12 usos de caída de
-- tensión») y los fallos del programa, agrupados. Ni quién, ni desde qué IP, ni
-- nada que relacione dos visitas: no hay ningún identificador que guardar.
--
-- Escribe el servidor (functions/api/medida.ts, con la clave secreta) y lee
-- solo un administrador, desde su cuenta.

create table if not exists public.usage_counts (
  day date not null,
  event text not null check (event in ('ver', 'usar', 'descargar', 'limite', 'pagar')),
  path text not null check (char_length(path) between 1 and 100),
  hits integer not null default 0 check (hits >= 0),
  primary key (day, event, path)
);

alter table public.usage_counts enable row level security;
revoke all on public.usage_counts from anon, authenticated;

create table if not exists public.client_errors (
  -- Huella del fallo (nombre, mensaje y página): el mismo fallo suma, no se repite.
  fingerprint text primary key check (char_length(fingerprint) = 32),
  -- 'carga': no se pudo descargar una pieza (casi siempre, falta de cobertura). 'fallo': error del programa.
  kind text not null check (kind in ('carga', 'fallo')),
  name text not null check (char_length(name) <= 60),
  message text not null check (char_length(message) <= 200),
  path text not null check (char_length(path) between 1 and 100),
  -- Lo de la última vez: archivo y línea, versión de la web y navegador (sin más datos del dispositivo).
  place text not null default '' check (char_length(place) <= 120),
  build text not null default '' check (char_length(build) <= 20),
  browser text not null default '' check (char_length(browser) <= 40),
  hits integer not null default 0 check (hits >= 0),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  -- Cuándo se avisó por correo al titular (una vez por fallo).
  notified_at timestamptz
);

alter table public.client_errors enable row level security;
revoke all on public.client_errors from anon, authenticated;

-- Suma lo que manda una visita. El servidor ya ha comprobado los datos; aquí se
-- pone tope a lo que puede crecer si alguien manda peticiones a propósito.
create or replace function public.metrics_add(p_events jsonb, p_errors jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := public.madrid_today();
  v_rows integer;
  v_item record;
  v_fingerprint text;
begin
  select count(*) into v_rows from public.usage_counts where day = v_day;
  for v_item in
    select item.event, item.path, count(*)::integer as hits
      from jsonb_to_recordset(p_events) as item(event text, path text)
     group by item.event, item.path
     order by item.event, item.path
     limit 40
  loop
    if v_rows >= 1500 and not exists (
      select 1 from public.usage_counts u where u.day = v_day and u.event = v_item.event and u.path = v_item.path
    ) then
      v_item.path := '(otras)';
    end if;
    insert into public.usage_counts as u (day, event, path, hits)
    values (v_day, v_item.event, v_item.path, v_item.hits)
    on conflict (day, event, path) do update set hits = u.hits + excluded.hits;
  end loop;

  select count(*) into v_rows from public.client_errors where first_seen > now() - interval '1 day';
  for v_item in
    select item.kind, item.name, item.message, item.path, item.place, item.build, item.browser
      from jsonb_to_recordset(p_errors) as item(kind text, name text, message text, path text, place text, build text, browser text)
     limit 5
  loop
    v_fingerprint := md5(v_item.name || '|' || v_item.message || '|' || v_item.path);
    update public.client_errors e
       set hits = e.hits + 1, last_seen = now(), place = v_item.place, build = v_item.build, browser = v_item.browser
     where e.fingerprint = v_fingerprint;
    if not found and v_rows < 50 then
      insert into public.client_errors (fingerprint, kind, name, message, path, place, build, browser, hits)
      values (v_fingerprint, v_item.kind, v_item.name, v_item.message, v_item.path, v_item.place, v_item.build, v_item.browser, 1)
      on conflict (fingerprint) do update set hits = public.client_errors.hits + 1, last_seen = now();
      v_rows := v_rows + 1;
    end if;
  end loop;
end;
$$;

revoke execute on function public.metrics_add(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.metrics_add(jsonb, jsonb) to service_role;

-- Fallos del programa de los que aún no se ha avisado al titular.
create or replace function public.errors_to_notify()
returns table (fingerprint text, name text, message text, path text, place text, build text, browser text, hits integer, last_seen timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.fingerprint, e.name, e.message, e.path, e.place, e.build, e.browser, e.hits, e.last_seen
    from public.client_errors e
   where e.kind = 'fallo' and e.notified_at is null and e.last_seen > now() - interval '7 days'
   order by e.hits desc, e.last_seen desc
   limit 20;
$$;

revoke execute on function public.errors_to_notify() from public, anon, authenticated;
grant execute on function public.errors_to_notify() to service_role;

create or replace function public.errors_notified(p_fingerprints text[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.client_errors set notified_at = now() where fingerprint = any (p_fingerprints) and notified_at is null;
$$;

revoke execute on function public.errors_notified(text[]) from public, anon, authenticated;
grant execute on function public.errors_notified(text[]) to service_role;

-- Lo que cada usuario guarda en su cuenta: su logo y los datos de su empresa,
-- sus proyectos, sus presupuestos, actas y partes, su agenda y sus precios.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0004_limites.sql.
-- Solo AÑADE una tabla y funciones nuevas: no cambia nada de lo anterior.
--
-- Reglas (config/planes.ts):
--  · Logo y datos de la empresa ('marca'): cualquier cuenta puede guardarlos.
--  · Proyectos: Gratis 3, quien ha comprado documentos sueltos 5, Pro sin
--    límite. El límite es al CREAR: lo ya guardado se puede abrir, cambiar y
--    borrar siempre, aunque se cancele el plan.
--  · Presupuestos, actas y partes: Pro y Pro con planos, todos. Sin Pro, solo
--    los de un proyecto cuyo expediente se pagó (documento suelto o plan).
--  · Agenda y precios propios en la cuenta (para tenerlos en todos los
--    aparatos): Pro y Pro con planos.
--
-- Seguridad: la tabla no se puede leer ni escribir directamente; solo con
-- estas funciones, que usan siempre la cuenta de quien ha iniciado sesión
-- (auth.uid()) y miran el plan en `profiles`, que el usuario no puede cambiar.
-- Los datos van en JSON tal cual los prepara la web: el servidor solo mira su
-- tamaño, nunca los interpreta.

create table if not exists public.user_docs (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Qué es: marca (logo y empresa), proyecto, acta, parte, presupuesto, agenda o tarifa (precios propios).
  kind text not null check (kind in ('marca', 'proyecto', 'acta', 'parte', 'presupuesto', 'agenda', 'tarifa')),
  id text not null check (id ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  -- Proyecto al que pertenece un acta, un parte o un presupuesto (si pertenece a alguno).
  project_id text check (project_id is null or project_id ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  -- Solo en proyectos: huella de su expediente (la misma de `document_uses`).
  doc_key text check (doc_key is null or doc_key ~ '^[0-9a-f]{64}$'),
  data jsonb not null,
  -- Fecha del último cambio según el aparato que lo hizo: decide qué versión es la más nueva.
  client_updated_at timestamptz not null,
  updated_at timestamptz not null default now(),
  -- Borrado: se conserva la fila vacía un tiempo para que los demás aparatos lo sepan.
  deleted boolean not null default false,
  primary key (user_id, kind, id)
);

alter table public.user_docs enable row level security;
revoke all on public.user_docs from anon, authenticated;

create index if not exists user_docs_project on public.user_docs (user_id, project_id) where project_id is not null;

-- Fecha en el mismo formato que usa la web (ISO con milisegundos y «Z»).
create or replace function public.iso_ms(p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;

revoke execute on function public.iso_ms(timestamptz) from public, anon, authenticated;

-- Qué permite el plan de una cuenta. Uso interno de las funciones de abajo.
create or replace function public.account_limits(p_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_pro boolean;
  v_pack boolean;
begin
  select * into v_profile from public.profiles where id = p_uid;
  if not found then
    raise exception 'No hay perfil para esta cuenta';
  end if;
  v_pro := v_profile.plan in ('pro', 'proPlanos');
  -- Ha comprado (o le han dado) documentos sueltos alguna vez.
  v_pack := v_profile.document_credits > 0
    or exists (select 1 from public.pack_purchases where user_id = p_uid)
    or exists (select 1 from public.document_uses where user_id = p_uid and source = 'pack');
  return jsonb_build_object(
    'plan', v_profile.plan,
    'plan_status', v_profile.plan_status,
    'credits', v_profile.document_credits,
    'pro', v_pro,
    'pack', v_pack,
    -- Proyectos que se pueden tener guardados; null = sin límite.
    'project_limit', case when v_pro then null when v_pack then 5 else 3 end
  );
end;
$$;

revoke execute on function public.account_limits(uuid) from public, anon, authenticated;

-- ¿El expediente de ese proyecto se pagó (documento suelto o plan)?
create or replace function public.project_paid(p_uid uuid, p_project_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.user_docs p
      join public.document_uses u on u.user_id = p.user_id and u.doc_key = p.doc_key
     where p.user_id = p_uid
       and p.kind = 'proyecto'
       and p.id = p_project_id
       and not p.deleted
       and u.source in ('pack', 'plan')
  );
$$;

revoke execute on function public.project_paid(uuid, text) from public, anon, authenticated;

-- Lo que la web necesita saber de la cuenta para enseñar u ocultar cada cosa.
create or replace function public.my_account()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  return public.account_limits(v_uid) || jsonb_build_object(
    'projects', (select count(*) from public.user_docs where user_id = v_uid and kind = 'proyecto' and not deleted),
    -- Huellas de los expedientes pagados: esos salen con el logo y sin marca.
    'paid_keys', coalesce(
      (select jsonb_agg(k.doc_key)
         from (select doc_key from public.document_uses
                where user_id = v_uid and source in ('pack', 'plan')
                order by created_at desc limit 2000) k),
      '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

-- Índice de lo guardado de un tipo (sin los datos, que pueden pesar): con él
-- cada aparato sabe qué le falta por bajar y qué le falta por subir.
create or replace function public.docs_manifest(p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  return coalesce(
    (select jsonb_agg(row_to_json(m) order by m.at desc)
       from (select d.id,
                    public.iso_ms(d.client_updated_at) as at,
                    d.deleted,
                    d.project_id,
                    d.doc_key,
                    -- De los proyectos, lo justo para pintar la lista.
                    case when d.kind = 'proyecto' and not d.deleted then jsonb_build_object(
                      'name', left(coalesce(d.data ->> 'name', ''), 200),
                      'client', left(coalesce(d.data ->> 'client', ''), 200),
                      'address', left(coalesce(d.data ->> 'address', ''), 300),
                      'paid', exists (select 1 from public.document_uses u
                                       where u.user_id = d.user_id and u.doc_key = d.doc_key and u.source in ('pack', 'plan'))
                    ) end as meta
               from public.user_docs d
              where d.user_id = v_uid and d.kind = p_kind
              limit 6000) m),
    '[]'::jsonb);
end;
$$;

revoke execute on function public.docs_manifest(text) from public, anon;
grant execute on function public.docs_manifest(text) to authenticated;

-- Los datos completos de hasta 100 elementos de un tipo.
create or replace function public.docs_get(p_kind text, p_ids text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) > 100 then
    raise exception 'Demasiados elementos a la vez';
  end if;
  return coalesce(
    (select jsonb_agg(jsonb_build_object(
              'id', d.id,
              'at', public.iso_ms(d.client_updated_at),
              'deleted', d.deleted,
              'project_id', d.project_id,
              'doc_key', d.doc_key,
              'data', d.data))
       from public.user_docs d
      where d.user_id = v_uid and d.kind = p_kind and d.id = any (p_ids)),
    '[]'::jsonb);
end;
$$;

revoke execute on function public.docs_get(text, text[]) from public, anon;
grant execute on function public.docs_get(text, text[]) to authenticated;

-- Guarda (crea o cambia) un elemento. Devuelve {ok:true, at} o {ok:false, reason}:
--  · 'plan': el plan de la cuenta no incluye guardar esto.
--  · 'limit': ya tiene todos los proyectos que permite su plan (va con `limit`).
--  · 'stale': en la cuenta hay una versión más nueva (va con su fecha, `at`).
--  · 'conflict': con `p_expected`, la versión de la cuenta no es la que se esperaba
--    (otro aparato la cambió o la borró); va con `at` y `deleted`. Con
--    `p_expected` = 1970-01-01 se espera que en la cuenta no haya nada todavía.
--  · 'size' (pesa demasiado), 'full' (demasiados elementos) o 'clock' (la fecha
--    del aparato va muy adelantada).
create or replace function public.doc_put(
  p_kind text,
  p_id text,
  p_data jsonb,
  p_at timestamptz,
  p_project_id text default null,
  p_doc_key text default null,
  p_expected timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limits jsonb;
  v_row public.user_docs%rowtype;
  v_exists boolean;
  v_alive boolean;
  v_max_bytes integer;
  v_limit integer;
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if p_kind is null or p_kind not in ('marca', 'proyecto', 'acta', 'parte', 'presupuesto', 'agenda', 'tarifa') then
    raise exception 'Tipo de dato desconocido';
  end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_.:-]{1,80}$' then
    raise exception 'Identificador no válido';
  end if;
  -- De estos hay uno solo por cuenta.
  if p_kind in ('marca', 'agenda', 'tarifa') and p_id <> p_kind then
    raise exception 'Identificador no válido';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Datos no válidos';
  end if;
  if p_at is null then
    raise exception 'Falta la fecha del cambio';
  end if;
  if p_project_id is not null and p_project_id !~ '^[A-Za-z0-9_.:-]{1,80}$' then
    raise exception 'Proyecto no válido';
  end if;
  if p_doc_key is not null and p_doc_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Huella de expediente no válida';
  end if;
  if p_at > now() + interval '1 day' then
    return jsonb_build_object('ok', false, 'reason', 'clock');
  end if;

  v_max_bytes := case p_kind
    when 'marca' then 400000
    when 'proyecto' then 400000
    when 'acta' then 200000
    when 'parte' then 700000
    when 'presupuesto' then 400000
    when 'agenda' then 2000000
    else 100000
  end;
  if octet_length(p_data::text) > v_max_bytes then
    return jsonb_build_object('ok', false, 'reason', 'size');
  end if;

  -- Una sola operación a la vez por cuenta: así dos aparatos no se saltan un límite.
  perform 1 from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'No hay perfil para esta cuenta';
  end if;
  v_limits := public.account_limits(v_uid);

  select * into v_row from public.user_docs where user_id = v_uid and kind = p_kind and id = p_id;
  v_exists := found;
  v_alive := v_exists and not v_row.deleted;

  if p_expected = 'epoch'::timestamptz then
    -- Se esperaba que en la cuenta no hubiera nada (el primer guardado de un aparato).
    if v_alive then
      return jsonb_build_object('ok', false, 'reason', 'conflict',
        'at', public.iso_ms(v_row.client_updated_at), 'deleted', false);
    elsif v_exists and v_row.client_updated_at > p_at then
      return jsonb_build_object('ok', false, 'reason', 'stale',
        'at', public.iso_ms(v_row.client_updated_at), 'deleted', true);
    end if;
  elsif p_expected is not null then
    if not v_alive or v_row.client_updated_at <> p_expected then
      return jsonb_build_object('ok', false, 'reason', 'conflict',
        'at', case when v_exists then public.iso_ms(v_row.client_updated_at) end,
        'deleted', not v_alive);
    end if;
  elsif v_exists and v_row.client_updated_at > p_at then
    return jsonb_build_object('ok', false, 'reason', 'stale',
      'at', public.iso_ms(v_row.client_updated_at), 'deleted', v_row.deleted);
  end if;

  -- Qué permite el plan.
  if p_kind = 'proyecto' then
    if not v_alive then
      v_limit := (v_limits ->> 'project_limit')::integer;
      if v_limit is not null and (select count(*) from public.user_docs
                                   where user_id = v_uid and kind = 'proyecto' and not deleted) >= v_limit then
        return jsonb_build_object('ok', false, 'reason', 'limit', 'limit', v_limit);
      end if;
    end if;
  elsif p_kind in ('acta', 'parte', 'presupuesto') then
    if not (v_limits ->> 'pro')::boolean
       and not (p_project_id is not null and public.project_paid(v_uid, p_project_id)) then
      return jsonb_build_object('ok', false, 'reason', 'plan');
    end if;
  elsif p_kind in ('agenda', 'tarifa') then
    if not (v_limits ->> 'pro')::boolean then
      return jsonb_build_object('ok', false, 'reason', 'plan');
    end if;
  end if;

  -- Tope de elementos de cada tipo, para que nadie llene la base.
  if not v_alive and (select count(*) from public.user_docs
                       where user_id = v_uid and kind = p_kind and not deleted) >= 3000 then
    return jsonb_build_object('ok', false, 'reason', 'full');
  end if;

  insert into public.user_docs as d (user_id, kind, id, project_id, doc_key, data, client_updated_at, updated_at, deleted)
  values (
    v_uid, p_kind, p_id,
    case when p_kind in ('acta', 'parte', 'presupuesto') then p_project_id end,
    case when p_kind = 'proyecto' then p_doc_key end,
    p_data, p_at, now(), false
  )
  on conflict (user_id, kind, id) do update
    set project_id = excluded.project_id,
        doc_key = excluded.doc_key,
        data = excluded.data,
        client_updated_at = excluded.client_updated_at,
        updated_at = now(),
        deleted = false;

  return jsonb_build_object('ok', true, 'at', public.iso_ms(p_at));
end;
$$;

revoke execute on function public.doc_put(text, text, jsonb, timestamptz, text, text, timestamptz) from public, anon;
grant execute on function public.doc_put(text, text, jsonb, timestamptz, text, text, timestamptz) to authenticated;

-- Borra un elemento (cualquier plan puede borrar lo suyo). Si en la cuenta hay
-- una versión cambiada DESPUÉS de ese borrado, no se borra: {ok:false, reason:'stale'}.
create or replace function public.doc_delete(p_kind text, p_id text, p_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.user_docs%rowtype;
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if p_at is null then
    raise exception 'Falta la fecha del cambio';
  end if;
  if p_at > now() + interval '1 day' then
    return jsonb_build_object('ok', false, 'reason', 'clock');
  end if;
  select * into v_row from public.user_docs where user_id = v_uid and kind = p_kind and id = p_id for update;
  if not found or v_row.deleted then
    return jsonb_build_object('ok', true);
  end if;
  if v_row.client_updated_at > p_at then
    return jsonb_build_object('ok', false, 'reason', 'stale', 'at', public.iso_ms(v_row.client_updated_at), 'deleted', false);
  end if;
  update public.user_docs
     set deleted = true, data = '{}'::jsonb, project_id = null, doc_key = null,
         client_updated_at = p_at, updated_at = now()
   where user_id = v_uid and kind = p_kind and id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.doc_delete(text, text, timestamptz) from public, anon;
grant execute on function public.doc_delete(text, text, timestamptz) to authenticated;

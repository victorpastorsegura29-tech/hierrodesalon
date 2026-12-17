-- Correcciones de los planos en la cuenta (Pro con planos), 17-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0008_informes.sql.
-- No borra ni cambia datos: añade el tipo 'plano' a lo que se guarda en la
-- cuenta (user_docs) y vuelve a crear doc_put para aceptarlo.
--
-- Qué se guarda de cada plano: sus correcciones a mano y sus ajustes (puntos,
-- estancias, circuitos, capas, símbolos, plantas, unidades, alturas...), con
-- el nombre y el tamaño de los archivos. NO se guarda el archivo del plano:
-- al abrir el mismo plano en cualquier dispositivo, la web reconoce su
-- contenido y le vuelve a poner las correcciones.
--
-- Reglas: guardar, solo con Pro con planos (plan 'proPlanos'); hasta 500
-- planos por cuenta y 300 kB cada uno. Leer y borrar, con cualquier plan
-- (quien deja Pro con planos no pierde lo guardado). docs_manifest, docs_get
-- y doc_delete ya valen para cualquier tipo.

alter table public.user_docs drop constraint if exists user_docs_kind_check;
alter table public.user_docs add constraint user_docs_kind_check
  check (kind in ('marca', 'proyecto', 'acta', 'parte', 'presupuesto', 'agenda', 'tarifa', 'plano'));

-- Igual que en 0005_datos_de_la_cuenta.sql, con el tipo 'plano'.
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
  if p_kind is null or p_kind not in ('marca', 'proyecto', 'acta', 'parte', 'presupuesto', 'agenda', 'tarifa', 'plano') then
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
    when 'plano' then 300000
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
  elsif p_kind = 'plano' then
    -- Las correcciones de los planos, solo con Pro con planos.
    if (v_limits ->> 'plan') is distinct from 'proPlanos' then
      return jsonb_build_object('ok', false, 'reason', 'plan');
    end if;
  end if;

  -- Tope de elementos de cada tipo, para que nadie llene la base.
  if not v_alive and (select count(*) from public.user_docs
                       where user_id = v_uid and kind = p_kind and not deleted) >= (case when p_kind = 'plano' then 500 else 3000 end) then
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

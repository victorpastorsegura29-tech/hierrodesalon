-- Documentos sueltos con tu logo, 24-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0011_desistimientos.sql.
-- No borra ni cambia datos: añade una función y vuelve a crear account_limits.
--
-- 1. use_document_credit: gasta un documento suelto en una obra porque así se
--    ha pedido. Con use_document, quien compraba documentos sueltos gastaba
--    antes los 2 gratis del mes, que salen con la marca de InstalaCalc y sin
--    su logo; y una obra hecha gratis no se podía pasar a su logo ni pagando.
--      · Obra nueva: gasta un documento suelto aunque queden gratis.
--      · Obra ya hecha gratis: gasta uno y pasa a pagada (con logo).
--      · Obra ya pagada, o con Pro: no gasta ninguno.
--    Contesta lo mismo que use_document.
--
-- 2. account_limits: una compra devuelta entera ya no cuenta como «ha comprado
--    documentos sueltos» (5 proyectos y logo en los informes).

create or replace function public.use_document_credit(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_source text;
  v_free_used integer;
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Huella de expediente no válida';
  end if;

  -- La misma cola que use_document: dos descargas a la vez no gastan de más.
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'No hay perfil para esta cuenta';
  end if;

  select source into v_source from public.document_uses where user_id = v_uid and doc_key = p_key;
  if v_source in ('pack', 'plan') or v_profile.plan in ('pro', 'proPlanos') then
    return public.use_document(p_key);
  end if;

  if v_profile.document_credits <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'limit', 'credits', 0);
  end if;

  update public.profiles set document_credits = document_credits - 1 where id = v_uid;
  insert into public.document_uses (user_id, doc_key, source) values (v_uid, p_key, 'pack')
  on conflict (user_id, doc_key) do update set source = 'pack';

  select count(*) into v_free_used
    from public.document_uses
   where user_id = v_uid and source = 'free' and created_at >= public.month_start();
  return jsonb_build_object('ok', true, 'again', false, 'source', 'pack',
    'free_left', greatest(0, 2 - v_free_used), 'credits', v_profile.document_credits - 1);
end;
$$;

revoke execute on function public.use_document_credit(text) from public, anon;
grant execute on function public.use_document_credit(text) to authenticated;

-- Igual que en 0005_datos_de_la_cuenta.sql, salvo las compras devueltas.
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
  -- Ha comprado (o le han dado) documentos sueltos alguna vez, sin contar lo devuelto entero.
  v_pack := v_profile.document_credits > 0
    or exists (select 1 from public.pack_purchases where user_id = p_uid and removed < documents)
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

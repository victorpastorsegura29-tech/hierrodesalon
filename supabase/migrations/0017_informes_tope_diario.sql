-- Tope diario de informes con código desde el mismo sitio.
--
-- Había uno por hora (60), pero nada impedía repetirlo hora tras hora y llenar
-- la base. Es la función de 0008 con una condición más; los permisos de la
-- función se conservan al reemplazarla.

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
  -- Como mucho 60 informes por hora y 200 al día desde el mismo sitio, y 300 al día por cuenta
  if p_ip_hash is not null and (
    select count(*) from public.report_checks
     where ip_hash = p_ip_hash and created_at > now() - interval '1 hour'
  ) >= 60 then
    return jsonb_build_object('ok', false, 'reason', 'muchos');
  end if;
  if p_ip_hash is not null and (
    select count(*) from public.report_checks
     where ip_hash = p_ip_hash and created_at > now() - interval '1 day'
  ) >= 200 then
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

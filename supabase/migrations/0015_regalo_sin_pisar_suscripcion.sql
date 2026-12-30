-- Regalar un plan sin pisar una suscripción de pago, 28-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0014_copias.sql y
-- ANTES de publicar la web que la usa. No borra ni cambia datos: solo sustituye
-- la función del panel de administración.
--
-- Antes, al dar un plan o unos documentos a quien ya pagaba, se borraba el
-- estado de su suscripción: Stripe seguía cobrando, pero la cuenta decía otra
-- cosa (se podía pagar dos veces o borrar la cuenta con la suscripción viva).
-- Ahora, con una suscripción de pago en marcha el plan no se toca, y con
-- p_plan = 'keep' se suman documentos sin cambiar el plan de nadie.

create or replace function public.admin_grant_plan(p_email text, p_plan text, p_documents integer default 0)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
begin
  if not public.is_admin() then
    raise exception 'Solo para administradores';
  end if;
  if p_plan is null or p_plan not in ('free', 'pro', 'proPlanos', 'keep') then
    raise exception 'Plan desconocido';
  end if;
  if p_documents is null or p_documents < 0 or p_documents > 1000 then
    raise exception 'Número de documentos no válido';
  end if;
  if p_plan = 'keep' then
    update public.profiles set document_credits = document_credits + p_documents where email = v_email;
    return found;
  end if;
  -- Los estados que pone Stripe mientras hay algo pagado (lib/pagos/avisos.ts).
  -- La condición va en el propio update: si la compra entra a la vez, no se pisa.
  update public.profiles
     set plan = p_plan,
         plan_status = case when p_plan = 'free' then null else 'regalo' end,
         plan_period_end = null,
         document_credits = document_credits + p_documents
   where email = v_email
     and coalesce(plan_status, '') not in ('active', 'trialing', 'past_due', 'cancela_al_final');
  if found then
    return true;
  end if;
  if exists (select 1 from public.profiles where email = v_email) then
    raise exception 'Esa cuenta tiene una suscripción de pago en marcha: su plan no se puede cambiar desde aquí. Para darle documentos, elige «Dejar el plan como está».';
  end if;
  return false;
end;
$$;

revoke execute on function public.admin_grant_plan(text, text, integer) from public, anon;
grant execute on function public.admin_grant_plan(text, text, integer) to authenticated;

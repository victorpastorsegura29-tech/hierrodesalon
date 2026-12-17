-- Arreglos de la revisión del 17-dic-2026. Se ejecuta una vez en Supabase →
-- SQL Editor, después de 0006_avisos_por_correo.sql. Solo cambia dos funciones
-- (create or replace): no toca tablas ni datos.
--
-- 1. Borrar un elemento (doc_delete) bloquea antes la fila del perfil, igual
--    que guardar (doc_put). Sin eso, si un dispositivo borra un acta justo
--    mientras otro sube una versión más vieja de la misma, el guardado podía
--    deshacer el borrado más nuevo.
--
-- 2. «Borrar mi cuenta» no deja borrar una cuenta con una suscripción que se
--    renueva: Stripe la seguiría cobrando y la persona ya no podría entrar a
--    cancelarla. Primero se cancela en «Gestionar mi plan y recibos» (la web
--    ya lo pide; esto lo asegura también en la base).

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
  -- Una sola operación a la vez por cuenta (la misma cola que doc_put)
  perform 1 from public.profiles where id = v_uid for update;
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

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if exists (
    select 1 from public.profiles
     where id = auth.uid()
       and plan <> 'free'
       and stripe_customer_id is not null
       and plan_status in ('active', 'trialing', 'past_due')
  ) then
    raise exception 'Cancela antes tu suscripción en «Gestionar mi plan y recibos»';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Devoluciones de documentos sueltos y permiso del servidor de pagos, 17-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0009_planos.sql.
-- No borra datos: da un permiso, añade una columna a pack_purchases y una función nueva.
--
-- PERMISO: el servidor de pagos (clave secreta, rol service_role) lee el perfil
-- antes de abrir el pago de Stripe y le pone el plan cuando llega el aviso.
-- Este proyecto de Supabase no da permisos automáticos en las tablas nuevas,
-- y 0001 no se lo dio: sin esto, «Pagar» falla con «permission denied for
-- table profiles» (visto en la vista previa el 17-dic-2026).
grant select, update on public.profiles to service_role;
--
-- Cuando se devuelve (entera o en parte) la compra de un pack desde Stripe,
-- el aviso charge.refunded llama a revoke_pack_credits con el total de
-- documentos que corresponden a lo devuelto. Se guarda cuántos se han quitado
-- ya, así un aviso repetido o una segunda devolución parcial solo quitan la
-- diferencia. Nunca deja el saldo por debajo de 0 (si ya los ha gastado, no
-- se le puede quitar más de lo que tiene).

alter table public.pack_purchases
  add column if not exists removed integer not null default 0 check (removed >= 0);

create or replace function public.revoke_pack_credits(
  p_session_id text,
  p_removed_total integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.pack_purchases%rowtype;
  v_target integer;
  v_delta integer;
begin
  select * into v_purchase
    from public.pack_purchases
   where stripe_session_id = p_session_id
   for update;
  if not found then
    return 0; -- Pago que no sumó documentos (o de otra cosa): nada que quitar.
  end if;
  v_target := least(greatest(coalesce(p_removed_total, 0), 0), v_purchase.documents);
  v_delta := v_target - v_purchase.removed;
  if v_delta <= 0 then
    return 0; -- Ya quitados: Stripe repitió el aviso.
  end if;
  update public.pack_purchases set removed = v_target where stripe_session_id = p_session_id;
  update public.profiles
     set document_credits = greatest(0, document_credits - v_delta)
   where id = v_purchase.user_id;
  return v_delta;
end;
$$;

revoke execute on function public.revoke_pack_credits(text, integer) from public, anon, authenticated;
grant execute on function public.revoke_pack_credits(text, integer) to service_role;

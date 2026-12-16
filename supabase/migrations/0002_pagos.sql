-- Pagos con Stripe: documentos sueltos sin sumar dos veces el mismo pago.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0001_perfiles.sql.
-- Solo la llama el servidor (los avisos de Stripe) con la clave secreta.

create table if not exists public.pack_purchases (
  stripe_session_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  documents integer not null check (documents > 0),
  created_at timestamptz not null default now()
);

alter table public.pack_purchases enable row level security;
revoke all on public.pack_purchases from anon, authenticated;

create or replace function public.grant_pack_credits(
  p_session_id text,
  p_user_id uuid,
  p_documents integer,
  p_customer_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.pack_purchases (stripe_session_id, user_id, documents)
  values (p_session_id, p_user_id, p_documents)
  on conflict (stripe_session_id) do nothing;
  if not found then
    return false; -- Ya sumado: Stripe repitió el aviso.
  end if;
  update public.profiles
     set document_credits = document_credits + p_documents,
         stripe_customer_id = coalesce(stripe_customer_id, p_customer_id)
   where id = p_user_id;
  return true;
end;
$$;

revoke execute on function public.grant_pack_credits(text, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.grant_pack_credits(text, uuid, integer, text) to service_role;

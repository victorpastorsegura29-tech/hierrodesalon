-- Cuentas de InstalaCalc: un perfil por usuario con su plan.
-- Se ejecuta una vez en Supabase → SQL Editor. Seguridad: cada usuario solo
-- puede LEER su propio perfil; el plan y los documentos los cambia solo el
-- servidor (los avisos de Stripe, con la clave secreta), nunca el navegador.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  -- Plan contratado: free, pro o proPlanos (como en config/planes.ts).
  plan text not null default 'free' check (plan in ('free', 'pro', 'proPlanos')),
  -- Documentos sueltos comprados que quedan por usar.
  document_credits integer not null default 0 check (document_credits >= 0),
  -- Datos de Stripe (se rellenan al pagar, en la fase de pagos).
  stripe_customer_id text unique,
  plan_status text,
  plan_period_end timestamptz,
  launch_price boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Cada usuario ve su perfil" on public.profiles;
create policy "Cada usuario ve su perfil"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

-- La API no da acceso a tablas nuevas por defecto: solo lectura para quien
-- ha iniciado sesión (y la regla de arriba lo limita a su propia fila).
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- Al registrarse alguien, se le crea su perfil en el plan gratis.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- «Borrar mi cuenta y mis datos»: cada usuario puede borrar solo la suya.
-- Al borrar el usuario se borra también su perfil (on delete cascade).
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
  delete from auth.users where id = auth.uid();
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

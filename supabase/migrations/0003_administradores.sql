-- Administradores de InstalaCalc: pueden dar planes y documentos gratis
-- (a sí mismos o a cualquier cuenta) y añadir otros administradores.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0002_pagos.sql.
--
-- Seguridad: la lista solo se lee y se cambia con estas funciones. Un correo
-- cuenta como administrador solo si la cuenta lo ha CONFIRMADO (así nadie
-- puede registrarse con el correo de otro y hacerse administrador).

create table if not exists public.admins (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- Primer administrador: el titular (16-dic-2026).
insert into public.admins (email) values ('victorpastorsegura29@gmail.com')
on conflict (email) do nothing;

-- ¿La persona que ha iniciado sesión es administradora?
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from auth.users u
      join public.admins a on a.email = lower(u.email)
     where u.id = auth.uid()
       and u.email_confirmed_at is not null
  );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Dar un plan (y documentos sueltos) gratis a una cuenta por su correo.
-- p_plan: 'free', 'pro' o 'proPlanos'. Devuelve false si no hay cuenta con ese correo.
create or replace function public.admin_grant_plan(p_email text, p_plan text, p_documents integer default 0)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo para administradores';
  end if;
  if p_plan not in ('free', 'pro', 'proPlanos') then
    raise exception 'Plan desconocido';
  end if;
  if p_documents is null or p_documents < 0 or p_documents > 1000 then
    raise exception 'Número de documentos no válido';
  end if;
  update public.profiles
     set plan = p_plan,
         plan_status = case when p_plan = 'free' then null else 'regalo' end,
         plan_period_end = null,
         document_credits = document_credits + p_documents
   where email = lower(trim(p_email));
  return found;
end;
$$;

revoke execute on function public.admin_grant_plan(text, text, integer) from public, anon;
grant execute on function public.admin_grant_plan(text, text, integer) to authenticated;

-- Añadir otro administrador (tendrá que crear y confirmar su cuenta con ese correo).
create or replace function public.admin_add(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo para administradores';
  end if;
  if p_email is null or position('@' in p_email) < 2 then
    raise exception 'Correo no válido';
  end if;
  insert into public.admins (email) values (lower(trim(p_email)))
  on conflict (email) do nothing;
end;
$$;

revoke execute on function public.admin_add(text) from public, anon;
grant execute on function public.admin_add(text) to authenticated;

-- Lista de administradores (solo la ven los administradores).
create or replace function public.admin_list()
returns table (email text, added_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo para administradores';
  end if;
  return query select a.email, a.added_at from public.admins a order by a.added_at;
end;
$$;

revoke execute on function public.admin_list() from public, anon;
grant execute on function public.admin_list() to authenticated;

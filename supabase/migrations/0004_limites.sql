-- Límites de los planes: boletines y memorias (CIE/MTD) y planos propios.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0003_administradores.sql.
-- La web solo los aplica cuando `features.payments` está encendido.
--
-- Reglas (config/planes.ts):
--  · Documentos: cada expediente (identificado por una huella que calcula la
--    web) se cobra UNA vez; volver a descargarlo es gratis. Pro y Pro con
--    planos: sin límite (uso razonable: 200 expedientes nuevos al mes).
--    Gratis: 2 expedientes nuevos al mes (mes natural, hora de Madrid); después
--    se gastan los documentos sueltos comprados, si hay.
--  · Planos propios (los ejemplos no cuentan): Pro con planos, sin límite; el
--    resto, 1 plano (el mismo se puede volver a abrir siempre).
--
-- Seguridad: las tablas no se pueden leer ni escribir directamente; solo con
-- estas funciones, que miran el plan en `profiles` (que el usuario no puede
-- cambiar) y bloquean la fila del perfil para que dos descargas a la vez no
-- se salten el límite.

create table if not exists public.document_uses (
  user_id uuid not null references auth.users (id) on delete cascade,
  doc_key text not null check (doc_key ~ '^[0-9a-f]{64}$'),
  -- Con qué se pagó: 'plan' (Pro), 'free' (de los 2 del mes) o 'pack' (documento suelto).
  source text not null check (source in ('plan', 'free', 'pack')),
  created_at timestamptz not null default now(),
  primary key (user_id, doc_key)
);

create table if not exists public.plan_uses (
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_key text not null check (plan_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, plan_key)
);

alter table public.document_uses enable row level security;
alter table public.plan_uses enable row level security;
revoke all on public.document_uses from anon, authenticated;
revoke all on public.plan_uses from anon, authenticated;

-- Principio del mes en curso, en hora de Madrid.
create or replace function public.month_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
$$;

revoke execute on function public.month_start() from public, anon, authenticated;

-- Pide permiso para descargar los documentos de un expediente.
-- Devuelve {ok, source, again, free_left, credits} o {ok:false, reason}. En «again», source es
-- con qué se pagó la primera vez (así un expediente pagado sigue saliendo sin marca).
-- reason: 'limit' (sin documentos gratis ni sueltos) o 'fair-use' (Pro, más de 200 en el mes).
create or replace function public.use_document(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_free_used integer;
  v_source text;
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Huella de expediente no válida';
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'No hay perfil para esta cuenta';
  end if;

  select count(*) into v_free_used
    from public.document_uses
   where user_id = v_uid and source = 'free' and created_at >= public.month_start();

  select source into v_source from public.document_uses where user_id = v_uid and doc_key = p_key;
  if found then
    return jsonb_build_object('ok', true, 'again', true, 'source', v_source,
      'free_left', greatest(0, 2 - v_free_used), 'credits', v_profile.document_credits);
  end if;

  if v_profile.plan in ('pro', 'proPlanos') then
    if (select count(*) from public.document_uses
         where user_id = v_uid and source = 'plan' and created_at >= public.month_start()) >= 200 then
      return jsonb_build_object('ok', false, 'reason', 'fair-use');
    end if;
    v_source := 'plan';
  elsif v_free_used < 2 then
    v_source := 'free';
    v_free_used := v_free_used + 1;
  elsif v_profile.document_credits > 0 then
    update public.profiles set document_credits = document_credits - 1 where id = v_uid;
    v_profile.document_credits := v_profile.document_credits - 1;
    v_source := 'pack';
  else
    return jsonb_build_object('ok', false, 'reason', 'limit',
      'free_left', 0, 'credits', v_profile.document_credits);
  end if;

  insert into public.document_uses (user_id, doc_key, source) values (v_uid, p_key, v_source);
  return jsonb_build_object('ok', true, 'again', false, 'source', v_source,
    'free_left', greatest(0, 2 - v_free_used), 'credits', v_profile.document_credits);
end;
$$;

revoke execute on function public.use_document(text) from public, anon;
grant execute on function public.use_document(text) to authenticated;

-- Pide permiso para abrir un plano propio. Devuelve {ok, again} o {ok:false, reason:'limit'}.
create or replace function public.use_plan(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_plan text;
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Huella de plano no válida';
  end if;

  select plan into v_plan from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'No hay perfil para esta cuenta';
  end if;

  if exists (select 1 from public.plan_uses where user_id = v_uid and plan_key = p_key) then
    return jsonb_build_object('ok', true, 'again', true);
  end if;
  if v_plan <> 'proPlanos' and exists (select 1 from public.plan_uses where user_id = v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;

  insert into public.plan_uses (user_id, plan_key) values (v_uid, p_key);
  return jsonb_build_object('ok', true, 'again', false);
end;
$$;

revoke execute on function public.use_plan(text) from public, anon;
grant execute on function public.use_plan(text) to authenticated;

-- Lo gastado, para enseñarlo en /cuenta.
create or replace function public.my_usage()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'free_used', (select count(*) from public.document_uses
                   where user_id = auth.uid() and source = 'free' and created_at >= public.month_start()),
    'month_documents', (select count(*) from public.document_uses
                   where user_id = auth.uid() and created_at >= public.month_start()),
    'plans_used', (select count(*) from public.plan_uses where user_id = auth.uid())
  );
$$;

revoke execute on function public.my_usage() from public, anon;
grant execute on function public.my_usage() to authenticated;

-- Desistimientos cuyo correo no ha salido, 28-dic-2026.
-- Se ejecuta una vez en Supabase → SQL Editor, después de 0015.
-- No borra ni cambia datos: una función nueva y admin_stats con un dato más.
--
-- Los correos de un desistimiento se reintentan 23 horas (0011). Si en ese
-- tiempo no salen, la declaración queda apuntada pero nadie se entera, y el
-- plazo para devolver el dinero es de 14 días. El panel del titular y el correo
-- de cada noche dicen ahora cuántas hay así.
--
-- Para quitar una de la lista, una vez contestada a mano:
--   update public.withdrawals set emailed_at = now() where id = '...';

create or replace function public.withdrawals_unsent()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from public.withdrawals
   where emailed_at is null and created_at <= now() - interval '23 hours';
$$;

revoke execute on function public.withdrawals_unsent() from public, anon, authenticated;
grant execute on function public.withdrawals_unsent() to service_role;

create or replace function public.admin_stats(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 400);
  v_from date := public.madrid_today() - (v_days - 1);
  v_since timestamptz := v_from::timestamp at time zone 'Europe/Madrid';
begin
  if not public.is_admin() then
    raise exception 'Solo para administradores';
  end if;
  return jsonb_build_object(
    'days', v_days,
    'from', v_from,
    'usage', (
      select coalesce(jsonb_agg(jsonb_build_object('event', t.event, 'path', t.path, 'hits', t.hits) order by t.hits desc, t.event, t.path), '[]'::jsonb)
        from (
          select u.event, u.path, sum(u.hits)::integer as hits
            from public.usage_counts u where u.day >= v_from
           group by u.event, u.path order by 3 desc limit 300
        ) t
    ),
    -- Las cuentas y compras de los administradores no cuentan: son pruebas.
    'accounts', (
      select count(*) from public.profiles p
       where p.created_at >= v_since and not exists (select 1 from public.admins a where a.email = lower(p.email))
    ),
    'packs', (
      select count(*) from public.pack_purchases k join public.profiles p on p.id = k.user_id
       where k.created_at >= v_since and not exists (select 1 from public.admins a where a.email = lower(p.email))
    ),
    'subscribers', (
      select count(*) from public.profiles p
       where p.plan in ('pro', 'proPlanos') and p.plan_status is distinct from 'regalo'
         and not exists (select 1 from public.admins a where a.email = lower(p.email))
    ),
    'errors', (
      select coalesce(jsonb_agg(to_jsonb(t) order by t.last_seen desc), '[]'::jsonb)
        from (
          select e.fingerprint, e.kind, e.name, e.message, e.path, e.place, e.build, e.browser, e.hits, e.first_seen, e.last_seen
            from public.client_errors e where e.last_seen >= v_since order by e.last_seen desc limit 30
        ) t
    ),
    'backup', (
      select jsonb_build_object('day', b.day, 'bytes', b.bytes, 'created_at', b.created_at)
        from public.backups b order by b.day desc limit 1
    ),
    'unsent_withdrawals', public.withdrawals_unsent()
  );
end;
$$;

revoke execute on function public.admin_stats(integer) from public, anon;
grant execute on function public.admin_stats(integer) to authenticated;

-- Menor preço de print à venda de cada obra, para a galeria mostrar "Original R$ X · Print a partir de R$ Y".
create or replace function public.print_min_prices() returns table(work_id uuid, from_cents int)
language sql stable security definer set search_path='' as $$
  select o.work_id, min(os.price_cents)::int
  from public.print_offers o
  join public.works wk on wk.id = o.work_id and wk.status <> 'review' and wk.hidden_at is null
  join public.print_offer_sizes os on os.offer_id = o.id and os.price_cents is not null
  where o.status = 'active' and public.is_member()
    and (o.edition = 'open' or o.sold_count + public._print_held(o.id) < o.edition_max)
  group by o.work_id
$$;
revoke execute on function public.print_min_prices() from public, anon;
grant execute on function public.print_min_prices() to authenticated;

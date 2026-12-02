-- Obra "só print": a artista vende reproduções, mas o original não está à venda (fica com ela, já foi vendido fora, etc.).
-- A obra aparece na galeria normalmente, só com a etiqueta Print. O banco recusa qualquer compra do original dela.
alter table public.works add column if not exists original_for_sale boolean not null default true;
alter table public.works drop constraint if exists works_price_check;
alter table public.works add constraint works_price_check check (price >= 500 or (not original_for_sale and price >= 0));

create or replace function public._original_for_sale_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.works where id = new.work_id and not original_for_sale) then
    raise exception 'Esta obra é só print: o original não está à venda.' using errcode='P0001';
  end if;
  return new;
end $$;
revoke execute on function public._original_for_sale_guard() from public, anon, authenticated;
drop trigger if exists orders_original_for_sale on public.orders;
create trigger orders_original_for_sale before insert on public.orders for each row execute function public._original_for_sale_guard();
drop trigger if exists cart_original_for_sale on public.cart_items;
create trigger cart_original_for_sale before insert on public.cart_items for each row when (new.kind = 'original') execute function public._original_for_sale_guard();

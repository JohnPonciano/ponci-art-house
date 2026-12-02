-- Sem preço mínimo para o original: qualquer valor a partir de R$ 1 (antes, R$ 500). Obra só print segue com preço 0.
alter table public.works drop constraint if exists works_price_check;
alter table public.works add constraint works_price_check check (price >= 1 or (not original_for_sale and price >= 0));

create or replace function public.update_work_price(p_work uuid, p_price int) returns void language plpgsql security definer set search_path='' as $$
begin
  if p_price is null or p_price < 1 then raise exception 'Informe um preço.' using errcode='P0001'; end if;
  update public.works set price = p_price where id = p_work and artist_id = auth.uid() and status in ('review','published') and original_for_sale;
  if not found then raise exception 'Não é possível alterar o preço desta obra.' using errcode='P0001'; end if;
end $$;

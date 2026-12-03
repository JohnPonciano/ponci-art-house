-- A artista oculta e remove as próprias obras quando quiser.
-- * Ocultar: a obra sai da galeria, da busca e da venda (original e prints); volta quando ela quiser.
-- * Remover: sem nenhuma venda, a obra é apagada de vez. Com vendas no histórico, fica arquivada (oculta para sempre,
--   prints pausados), porque contratos e pedidos precisam continuar apontando para ela.
-- * Enquanto alguém está pagando a obra ou um print dela está em produção, nada disso é permitido.
-- Quem comprou continua vendo a obra nos seus pedidos.

alter table public.works add column if not exists hidden_at timestamptz;
alter table public.works add column if not exists archived_at timestamptz;

drop policy if exists "obras: vitrine para membros e ateliê para a artista" on public.works;
create policy "obras: vitrine para membros e ateliê para a artista" on public.works for select to authenticated
  using (artist_id = (select auth.uid()) or (status <> 'review' and (select public.is_member()) and (hidden_at is null
    or exists(select 1 from public.orders o where o.work_id = works.id and o.buyer_id = (select auth.uid()))
    or exists(select 1 from public.print_orders po where po.work_id = works.id and po.buyer_id = (select auth.uid())))));

-- obra oculta não vende: nem original, nem print, nem sacola
create or replace function public._work_visible_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.works where id = new.work_id and hidden_at is not null) then
    raise exception 'A artista tirou esta obra da galeria.' using errcode='P0001';
  end if;
  return new;
end $$;
revoke execute on function public._work_visible_guard() from public, anon, authenticated;
drop trigger if exists orders_work_visible on public.orders;
create trigger orders_work_visible before insert on public.orders for each row execute function public._work_visible_guard();
drop trigger if exists print_orders_work_visible on public.print_orders;
create trigger print_orders_work_visible before insert on public.print_orders for each row execute function public._work_visible_guard();
drop trigger if exists cart_work_visible on public.cart_items;
create trigger cart_work_visible before insert on public.cart_items for each row execute function public._work_visible_guard();

create or replace function public._work_busy(p_work uuid) returns text language sql stable security definer set search_path='' as $$
  select case
    when exists(select 1 from public.orders where work_id = p_work and cancelled_at is null and stage = 0) then 'Alguém está pagando esta obra agora. Espere o pagamento ou o prazo de 3 dias.'
    when exists(select 1 from public.print_orders where work_id = p_work and status in ('in_production','shipped')) then 'Tem print desta obra em produção ou a caminho. Espere a entrega.'
  end
$$;
revoke execute on function public._work_busy(uuid) from public, anon, authenticated;

create or replace function public.set_work_hidden(p_work uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path='' as $$
declare wk public.works; b text;
begin
  select * into wk from public.works where id = p_work and artist_id = auth.uid() for update;
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  if wk.archived_at is not null then raise exception 'Esta obra foi removida.' using errcode='P0001'; end if;
  if wk.status = 'review' then raise exception 'A obra ainda está em curadoria e não aparece na galeria.' using errcode='P0001'; end if;
  if coalesce(p_hidden, false) then
    b := public._work_busy(wk.id);
    if b is not null then raise exception '%', b using errcode='P0001'; end if;
    update public.works set hidden_at = coalesce(hidden_at, now()) where id = wk.id;
    delete from public.cart_items where work_id = wk.id;
  else
    update public.works set hidden_at = null where id = wk.id;
  end if;
end $$;

create or replace function public.remove_work(p_work uuid) returns text
language plpgsql security definer set search_path='' as $$
declare wk public.works; b text;
begin
  select * into wk from public.works where id = p_work and artist_id = auth.uid() for update;
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  if wk.archived_at is not null then return 'archived'; end if;
  b := public._work_busy(wk.id);
  if b is not null then raise exception '%', b using errcode='P0001'; end if;
  if not exists(select 1 from public.orders where work_id = wk.id) and not exists(select 1 from public.print_orders where work_id = wk.id) then
    delete from public.works where id = wk.id;
    return 'deleted';
  end if;
  update public.works set archived_at = now(), hidden_at = coalesce(hidden_at, now()) where id = wk.id;
  update public.print_offers set status = 'paused', updated_at = now() where work_id = wk.id and status = 'active';
  delete from public.cart_items where work_id = wk.id;
  return 'archived';
end $$;
revoke execute on function public.set_work_hidden(uuid, boolean), public.remove_work(uuid) from public, anon;
grant execute on function public.set_work_hidden(uuid, boolean), public.remove_work(uuid) to authenticated;

-- arquivada não volta a vender prints
create or replace function public._print_offer_archived_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status = 'active' and exists(select 1 from public.works where id = new.work_id and archived_at is not null) then
    raise exception 'Esta obra foi removida: os prints não voltam à venda.' using errcode='P0001';
  end if;
  return new;
end $$;
revoke execute on function public._print_offer_archived_guard() from public, anon, authenticated;
drop trigger if exists print_offers_archived on public.print_offers;
create trigger print_offers_archived before update of status on public.print_offers for each row execute function public._print_offer_archived_guard();

-- prints de obra oculta saem da vitrine
create or replace function public.work_print_options(p_work uuid)
returns table(offer_id uuid, edition text, edition_max int, remaining int, signed boolean, numbered boolean,
              product_id uuid, product_name text, paper text, finish text, size_id uuid, label text, w_cm numeric, h_cm numeric, price_cents int,
              kind text, frame text, colors text[], sort int)
language sql stable security definer set search_path='' as $$
  select o.id, o.edition, o.edition_max, case when o.edition = 'limited' then o.edition_max - o.sold_count - public._print_held(o.id) end,
         o.signed and p.signable, o.numbered and p.signable,
         p.id, p.name, p.paper, p.finish, z.id, z.label, z.w_cm, z.h_cm, os.price_cents, p.kind, p.frame, p.colors, p.sort
  from public.print_offers o
  join public.works wk on wk.id = o.work_id and wk.status <> 'review' and wk.hidden_at is null
  join public.print_offer_sizes os on os.offer_id = o.id and os.price_cents is not null
  join public.print_products p on p.id = os.product_id
  join public.print_sizes z on z.id = os.size_id
  where o.work_id = p_work and o.status = 'active' and public.is_member()
    and (o.edition = 'open' or o.sold_count + public._print_held(o.id) < o.edition_max)
  order by p.sort, p.name, z.w_cm * z.h_cm
$$;

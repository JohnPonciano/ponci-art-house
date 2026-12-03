-- Tamanho personalizado: o comprador pede uma medida fora do catálogo (na proporção da obra), a PONCI orça com a gráfica
-- e manda o preço; o comprador aceita e paga como qualquer pedido. A produção é sempre acompanhada à mão no CRM.
-- Junto: confirmar o pagamento de um print pelo admin agora fecha o pedido (checkout) inteiro, não só o item.

create sequence if not exists public.print_size_req_seq start 1001;

create table if not exists public.print_size_requests (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('TAM-' || nextval('public.print_size_req_seq')),
  work_id uuid not null references public.works(id) on delete cascade,
  offer_id uuid not null references public.print_offers(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.print_products(id),
  w_cm numeric(6,1) not null check (w_cm between 10 and 150),
  h_cm numeric(6,1) not null check (h_cm between 10 and 150),
  frame_color text,
  note text not null default '' check (length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'quoted', 'accepted', 'declined', 'cancelled')),
  suggested_fee_cents int not null,
  cost_cents int, shipping_cents int, artist_fee_cents int, price_cents int, breakdown jsonb, supplier_id uuid,
  admin_note text, quoted_at timestamptz, quote_until timestamptz,
  print_order_id uuid references public.print_orders(id) on delete set null, checkout_id uuid references public.checkouts(id) on delete set null,
  decided_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists print_size_requests_buyer on public.print_size_requests(buyer_id, created_at desc);
create index if not exists print_size_requests_open on public.print_size_requests(status) where status in ('open', 'quoted');
alter table public.print_size_requests enable row level security;
drop policy if exists psr_read on public.print_size_requests;
create policy psr_read on public.print_size_requests for select to authenticated using (buyer_id = auth.uid() or public.is_admin());
revoke all on public.print_size_requests from anon;
grant select on public.print_size_requests to authenticated;

-- o que o comprador precisa para pedir: proporção do arquivo e o maior tamanho que cada acabamento aguenta
create or replace function public.print_custom_info(p_work uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare o public.print_offers; lw int; sw int;
begin
  if not public.is_member() then return null; end if;
  select o2.* into o from public.print_offers o2 join public.works w on w.id = o2.work_id and w.status <> 'review' and w.hidden_at is null
  where o2.work_id = p_work and o2.status = 'active' and o2.edition = 'open';
  if o.id is null or o.master_w is null then return null; end if;
  lw := greatest(o.master_w, o.master_h); sw := least(o.master_w, o.master_h);
  return jsonb_build_object('offer', o.id, 'w', o.master_w, 'h', o.master_h, 'products', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'kind', p.kind, 'colors', p.colors,
      'max_long', least(150, floor(lw / (p.min_dpi / 2.54))), 'max_short', least(150, floor(sw / (p.min_dpi / 2.54)))) order by p.sort, p.name)
    from public.print_products p
    where p.active and exists(select 1 from public.print_costs c where c.product_id = p.id and c.ended_at is null)
      and not (p.kind = 'quadro' and lower(o.master_path) ~ '\.tiff?$')), '[]'::jsonb));
end $$;
revoke execute on function public.print_custom_info(uuid) from public, anon;
grant execute on function public.print_custom_info(uuid) to authenticated;

-- comprador pede: informa a largura; a altura sai da proporção da obra
create or replace function public.request_print_size(p_work uuid, p_product uuid, p_w numeric, p_color text default null, p_note text default '') returns text
language plpgsql security definer set search_path='' as $$
declare o public.print_offers; p public.print_products; w numeric; h numeric; px numeric; v_ref text;
begin
  if not public.is_member() or public.my_role() <> 'buyer' then raise exception 'Só colecionadores pedem tamanhos.' using errcode='P0001'; end if;
  select o2.* into o from public.print_offers o2 join public.works wk on wk.id = o2.work_id and wk.status <> 'review' and wk.hidden_at is null
  where o2.work_id = p_work and o2.status = 'active';
  if o.id is null then raise exception 'Os prints desta obra não estão à venda agora.' using errcode='P0001'; end if;
  if o.edition <> 'open' then raise exception 'Esta obra tem edição limitada: só nos tamanhos da edição.' using errcode='P0001'; end if;
  select * into p from public.print_products where id = p_product and active;
  if p.id is null then raise exception 'Acabamento indisponível.' using errcode='P0001'; end if;
  w := round(p_w, 1); h := round(w * o.master_h / o.master_w, 1);
  if w < 10 or h < 10 then raise exception 'O menor tamanho é 10 cm de lado.' using errcode='P0001'; end if;
  if w > 150 or h > 150 then raise exception 'O maior tamanho é 150 cm de lado.' using errcode='P0001'; end if;
  px := p.min_dpi / 2.54;
  if greatest(o.master_w, o.master_h) < ceil(greatest(w, h) * px) or least(o.master_w, o.master_h) < ceil(least(w, h) * px) then
    raise exception 'O arquivo da obra não tem resolução para esse tamanho: o máximo é % × % cm.',
      floor(o.master_w / px), floor(o.master_h / px) using errcode='P0001'; end if;
  if exists(select 1 from public.print_offer_sizes os join public.print_sizes z on z.id = os.size_id
            where os.offer_id = o.id and os.product_id = p.id and os.price_cents is not null
              and abs(least(z.w_cm, z.h_cm) - least(w, h)) < 1 and abs(greatest(z.w_cm, z.h_cm) - greatest(w, h)) < 1) then
    raise exception 'Esse tamanho já está à venda: escolha na lista.' using errcode='P0001'; end if;
  if (select count(*) from public.print_size_requests where buyer_id = auth.uid() and status in ('open', 'quoted')) >= 3 then
    raise exception 'Você já tem 3 pedidos de tamanho em aberto. Aguarde a resposta ou cancele algum em Meus pedidos.' using errcode='P0001'; end if;
  insert into public.print_size_requests(work_id, offer_id, buyer_id, product_id, w_cm, h_cm, frame_color, note, suggested_fee_cents)
  values (p_work, o.id, auth.uid(), p.id, w, h, public._print_color(p.id, p_color), left(btrim(coalesce(p_note, '')), 500),
          public._print_fee_suggest('', w, h))
  returning ref into v_ref;
  return v_ref;
end $$;
revoke execute on function public.request_print_size(uuid, uuid, numeric, text, text) from public, anon;
grant execute on function public.request_print_size(uuid, uuid, numeric, text, text) to authenticated;

create or replace function public.cancel_print_size(p_req uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.print_size_requests set status = 'cancelled', decided_at = now(), updated_at = now()
  where id = p_req and buyer_id = auth.uid() and status in ('open', 'quoted');
  if not found then raise exception 'Pedido não encontrado ou já respondido.' using errcode='P0001'; end if;
end $$;
revoke execute on function public.cancel_print_size(uuid) from public, anon;
grant execute on function public.cancel_print_size(uuid) to authenticated;

-- admin orça: custo da gráfica + frete + remuneração da artista -> preço final pelas mesmas regras dos prints
create or replace function public.admin_quote_print_size(p_req uuid, p_cost_cents int, p_shipping_cents int, p_fee_cents int, p_note text default null) returns int
language plpgsql security definer set search_path='' as $$
declare r public.print_size_requests; pc public.print_costs; b jsonb;
begin
  perform public._require_admin();
  select * into r from public.print_size_requests where id = p_req for update;
  if r.id is null or r.status not in ('open', 'quoted') then raise exception 'Este pedido não está aberto.' using errcode='P0001'; end if;
  if coalesce(p_cost_cents, 0) < 100 then raise exception 'Informe o custo da gráfica.' using errcode='P0001'; end if;
  if coalesce(p_shipping_cents, -1) < 0 then raise exception 'Informe o frete (0 se já está no custo).' using errcode='P0001'; end if;
  select c.supplier_id into pc.supplier_id from public.print_costs c where c.product_id = r.product_id and c.ended_at is null order by c.created_at desc limit 1;
  pc.id := gen_random_uuid(); pc.product_id := r.product_id;
  pc.print_cents := p_cost_cents; pc.prep_cents := 0; pc.packaging_cents := 0; pc.shipping_cents := p_shipping_cents; pc.signed_extra_cents := 0;
  b := public._print_price(pc, false, p_fee_cents, public.commerce_current()) - 'cost_id' || jsonb_build_object('custom', true);
  update public.print_size_requests set status = 'quoted', cost_cents = p_cost_cents, shipping_cents = p_shipping_cents, artist_fee_cents = p_fee_cents,
    price_cents = (b->>'final')::int, breakdown = b, supplier_id = pc.supplier_id, admin_note = nullif(btrim(coalesce(p_note, '')), ''),
    quoted_at = now(), quote_until = now() + interval '7 days', updated_at = now()
  where id = r.id;
  return (b->>'final')::int;
end $$;
revoke execute on function public.admin_quote_print_size(uuid, int, int, int, text) from public, anon;
grant execute on function public.admin_quote_print_size(uuid, int, int, int, text) to authenticated;

create or replace function public.admin_decline_print_size(p_req uuid, p_note text) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public._require_admin();
  if length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'Explique ao comprador por que não dá.' using errcode='P0001'; end if;
  update public.print_size_requests set status = 'declined', admin_note = btrim(p_note), decided_at = now(), updated_at = now()
  where id = p_req and status in ('open', 'quoted');
  if not found then raise exception 'Este pedido não está aberto.' using errcode='P0001'; end if;
end $$;
revoke execute on function public.admin_decline_print_size(uuid, text) from public, anon;
grant execute on function public.admin_decline_print_size(uuid, text) to authenticated;

-- comprador aceita: vira um pedido de print (produção manual) e um pedido para pagar
create or replace function public.accept_print_size(p_req uuid, p_site text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.print_size_requests; o public.print_offers; p public.print_products; k public.kyc; wk public.works;
        sz uuid; lbl text; po public.print_orders; cid uuid; c_ref text;
begin
  if not public.is_member() or public.my_role() <> 'buyer' then raise exception 'Só colecionadores compram.' using errcode='P0001'; end if;
  select * into r from public.print_size_requests where id = p_req and buyer_id = auth.uid() for update;
  if r.id is null or r.status <> 'quoted' then raise exception 'Este orçamento não está disponível.' using errcode='P0001'; end if;
  if r.quote_until < now() then raise exception 'O orçamento venceu. Peça de novo que a gente refaz.' using errcode='P0001'; end if;
  select * into o from public.print_offers where id = r.offer_id;
  if o.status <> 'active' then raise exception 'Os prints desta obra saíram de venda.' using errcode='P0001'; end if;
  select * into k from public.kyc where user_id = auth.uid();
  if k.user_id is null or k.completed_at is null or coalesce(k.cep, '') = '' or coalesce(k.street, '') = '' or coalesce(k.city, '') = '' then
    raise exception 'Complete seu cadastro com o endereço de entrega antes de comprar.' using errcode='P0001'; end if;
  select * into p from public.print_products where id = r.product_id;
  select * into wk from public.works where id = r.work_id;
  lbl := replace(rtrim(rtrim(r.w_cm::text, '0'), '.'), '.', ',') || ' × ' || replace(rtrim(rtrim(r.h_cm::text, '0'), '.'), '.', ',');
  insert into public.print_sizes(label, w_cm, h_cm, active) values (lbl, least(r.w_cm, r.h_cm), greatest(r.w_cm, r.h_cm), false)
  on conflict (w_cm, h_cm) do nothing returning id into sz;
  if sz is null then select id into sz from public.print_sizes where w_cm = least(r.w_cm, r.h_cm) and h_cm = greatest(r.w_cm, r.h_cm); end if;
  insert into public.checkouts(buyer_id, total_cents, items) values (auth.uid(), r.price_cents, '[]') returning id, ref into cid, c_ref;
  insert into public.print_orders(offer_id, work_id, artist_id, buyer_id, product_id, size_id, product_name, size_label, w_cm, h_cm,
    price_cents, artist_fee_cents, breakdown, supplier_id, edition, edition_max, signed, numbered, ship_to,
    frame_color, orientation, master_path, supplier_api, checkout_id, expires_at)
  values (o.id, o.work_id, o.artist_id, auth.uid(), p.id, sz, p.name, lbl || ' (sob medida)', least(r.w_cm, r.h_cm), greatest(r.w_cm, r.h_cm),
    r.price_cents, r.artist_fee_cents, r.breakdown, r.supplier_id, 'open', null, false, false,
    jsonb_build_object('name', k.legal_name, 'phone', k.phone, 'cep', k.cep, 'street', k.street, 'number', k.number, 'complement', k.complement,
      'district', k.district, 'city', k.city, 'uf', k.uf),
    r.frame_color, public._print_orientation(o.master_w, o.master_h), o.master_path, null, cid, (select pay_until from public.checkouts where id = cid))
  returning * into po;
  update public.checkouts set items = jsonb_build_array(jsonb_build_object('kind', 'print', 'ref', po.ref, 'title', wk.title,
      'label', case when p.kind = 'quadro' then p.name || ' ' || lbl || ' cm (sob medida)' || coalesce(' · moldura ' || lower(r.frame_color), '')
                    else 'Print ' || lbl || ' cm (sob medida) · ' || p.name end,
      'price_cents', r.price_cents, 'image', wk.image_path))
  where id = cid;
  update public.print_size_requests set status = 'accepted', print_order_id = po.id, checkout_id = cid, decided_at = now(), updated_at = now() where id = r.id;
  perform public._mp_request_preference(cid, p_site);
  return jsonb_build_object('id', cid, 'ref', c_ref, 'mp', public._mp_token() is not null);
end $$;
revoke execute on function public.accept_print_size(uuid, text) from public, anon;
grant execute on function public.accept_print_size(uuid, text) to authenticated;

-- confirmar o pagamento de um print pelo admin: quando ele faz parte de um pedido, o pedido todo fica pago
create or replace function public.admin_confirm_print_payment(p_order uuid) returns int
language plpgsql security definer set search_path='' as $$
declare po public.print_orders;
begin
  perform public._require_admin();
  select * into po from public.print_orders where id = p_order;
  if po.id is null or po.status <> 'awaiting_payment' then raise exception 'Pedido não está aguardando pagamento.' using errcode='P0001'; end if;
  if po.checkout_id is not null then
    perform public._checkout_paid(po.checkout_id, 'manual: confirmado no ' || po.ref);
    return (select edition_no from public.print_orders where id = po.id);
  end if;
  return public._print_confirm(p_order);
end $$;

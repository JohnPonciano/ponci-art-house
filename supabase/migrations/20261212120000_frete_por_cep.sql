-- Frete pelo CEP: o comprador vê o frete real na sacola e escolhe Econômico ou Expresso.
--   Quadros (Printile): cotação da própria Printile (vale 30 min; o id vai junto no pedido).
--   Fine art (gráfica sem API): Melhor Envio, saindo do CEP da gráfica, em tubo.
--   Sem chave ou fora do ar: tabela de reserva (o frete que antes vinha embutido no preço).
-- A cotação é feita pela função shipping-quote (chave de serviço) e gravada em shipping_quotes; o checkout só aceita uma
-- cotação do próprio comprador, para a mesma sacola e o mesmo CEP, ainda válida. Originais seguem com frete incluso.

-- ---------- configuração ----------
create table if not exists public.ship_settings (
  id int primary key default 1 check (id = 1),
  weprint_cep text check (weprint_cep is null or weprint_cep ~ '^[0-9]{8}$'),
  me_sandbox boolean not null default false,
  me_connected_at timestamptz,
  me_label text,
  updated_at timestamptz not null default now()
);
insert into public.ship_settings(id) values (1) on conflict do nothing;
alter table public.ship_settings enable row level security;
drop policy if exists "frete: admin lê" on public.ship_settings;
create policy "frete: admin lê" on public.ship_settings for select to authenticated using ((select public.is_admin()));

create or replace function public._me_token() returns text language sql stable security definer set search_path='' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'melhorenvio_token' limit 1
$$;
revoke execute on function public._me_token() from public, anon, authenticated;

create or replace function public.admin_me_set_token(p_token text, p_sandbox boolean, p_label text default null) returns void
language plpgsql security definer set search_path='' as $$
declare v uuid;
begin
  perform public._require_admin();
  if p_token is null or length(btrim(p_token)) < 40 then raise exception 'Token inválido.' using errcode='P0001'; end if;
  select id into v from vault.secrets where name = 'melhorenvio_token';
  if v is null then perform vault.create_secret(btrim(p_token), 'melhorenvio_token', 'Melhor Envio · PONCI');
  else perform vault.update_secret(v, btrim(p_token)); end if;
  update public.ship_settings set me_sandbox = coalesce(p_sandbox, false), me_connected_at = now(), me_label = left(coalesce(p_label, 'Melhor Envio'), 120), updated_at = now() where id = 1;
end $$;

create or replace function public.admin_ship_settings(p_weprint_cep text) returns void
language plpgsql security definer set search_path='' as $$
declare c text := regexp_replace(coalesce(p_weprint_cep, ''), '\D', '', 'g');
begin
  perform public._require_admin();
  if c <> '' and length(c) <> 8 then raise exception 'CEP inválido.' using errcode='P0001'; end if;
  update public.ship_settings set weprint_cep = nullif(c, ''), updated_at = now() where id = 1;
end $$;
revoke execute on function public.admin_me_set_token(text, boolean, text), public.admin_ship_settings(text) from public, anon;
grant execute on function public.admin_me_set_token(text, boolean, text), public.admin_ship_settings(text) to authenticated;

-- ---------- o frete sai do preço do print ----------
alter table public.print_costs add column if not exists ship_fallback_cents int not null default 0 check (ship_fallback_cents >= 0);

do $$
declare c record;
begin
  for c in select * from public.print_costs where ended_at is null and shipping_cents > 0 and (valid_to is null or valid_to >= current_date) loop
    update public.print_costs set ended_at = now() where id = c.id;
    insert into public.print_costs(supplier_id, product_id, size_id, print_cents, prep_cents, packaging_cents, shipping_cents, signed_extra_cents,
      valid_from, valid_to, note, created_by, ship_fallback_cents)
    values (c.supplier_id, c.product_id, c.size_id, c.print_cents, c.prep_cents, c.packaging_cents, 0, c.signed_extra_cents,
      current_date, c.valid_to, left('Frete agora cobrado pelo CEP. ' || c.note, 300), 'frete_por_cep', c.shipping_cents);
  end loop;
end $$;

-- ofertas: mesmo valor para a artista, preço sem o frete embutido
do $$
declare r record; q jsonb; s public.commerce_settings;
begin
  for r in select os.offer_id, os.product_id, os.size_id, os.artist_fee_cents, os.breakdown, o.signed, p.signable
           from public.print_offer_sizes os join public.print_offers o on o.id = os.offer_id join public.print_products p on p.id = os.product_id
           where coalesce((os.breakdown->>'shipping')::int, 0) > 0 loop
    select * into s from public.commerce_settings where id = (r.breakdown->>'settings_id')::bigint;
    if s.id is null then s := public.commerce_current(); end if;
    begin
      q := public._print_price(public._print_best_cost(r.product_id, r.size_id), r.signed and r.signable, r.artist_fee_cents, s);
    exception when others then continue;
    end;
    update public.print_offer_sizes set breakdown = q, price_cents = (q->>'final')::int, cost_id = (q->>'cost_id')::uuid
    where offer_id = r.offer_id and product_id = r.product_id and size_id = r.size_id;
  end loop;
end $$;

-- reserva quando não há cotação: fine art em tubo, pelo maior lado
create or replace function public._ship_fallback(p_kind text, p_w numeric, p_h numeric, p_cost int) returns int
language sql immutable set search_path='' as $$
  select case when coalesce(p_cost, 0) > 0 then p_cost
              when greatest(p_w, p_h) <= 45 then 2900 when greatest(p_w, p_h) <= 70 then 3900
              when greatest(p_w, p_h) <= 100 then 4900 else 6900 end
$$;

-- ---------- cotações ----------
create table if not exists public.shipping_quotes (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references auth.users on delete cascade,
  cep text not null,
  items_hash text not null,
  options jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '25 minutes'
);
create index if not exists shipping_quotes_buyer_idx on public.shipping_quotes(buyer_id, created_at desc);
alter table public.shipping_quotes enable row level security;
drop policy if exists "frete: comprador lê a sua" on public.shipping_quotes;
create policy "frete: comprador lê a sua" on public.shipping_quotes for select to authenticated using (buyer_id = (select auth.uid()));

-- impressão digital da sacola + CEP: se mudar qualquer coisa, a cotação não vale
create or replace function public._cart_ship_hash(p_buyer uuid) returns text
language sql stable security definer set search_path='' as $$
  select md5(coalesce((select string_agg(c.id::text || ':' || coalesce(c.product_id::text, '') || ':' || coalesce(c.size_id::text, '') || ':' || coalesce(c.frame_color, ''), ',' order by c.id)
                       from public.cart_items c where c.buyer_id = p_buyer and c.kind = 'print'), '')
             || '|' || coalesce((select regexp_replace(coalesce(k.cep, ''), '\D', '', 'g') from public.kyc k where k.user_id = p_buyer), ''))
$$;
revoke execute on function public._cart_ship_hash(uuid) from public, anon, authenticated;

-- o que a função shipping-quote precisa (só a chave de serviço chama)
create or replace function public._shipping_context(p_buyer uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare k public.kyc; st public.ship_settings; items jsonb; n int;
begin
  select * into k from public.kyc where user_id = p_buyer;
  if k.user_id is null or coalesce(regexp_replace(coalesce(k.cep, ''), '\D', '', 'g'), '') !~ '^[0-9]{8}$' then
    return jsonb_build_object('error', 'Complete seu endereço de entrega para calcular o frete.'); end if;
  select count(*) into n from public.shipping_quotes where buyer_id = p_buyer and created_at > now() - interval '1 hour';
  if n >= 40 then return jsonb_build_object('error', 'Muitas cotações seguidas. Tente de novo em alguns minutos.'); end if;
  select * into st from public.ship_settings where id = 1;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'group', case when s.api = 'printile' then 'printile' else 'gráfica' end,
      'variant_id', pv.variant_id, 'w', z.w_cm, 'h', z.h_cm, 'value_cents', os.price_cents,
      'fallback_cents', public._ship_fallback(p.kind, z.w_cm, z.h_cm, pc.ship_fallback_cents)) order by c.created_at), '[]')
  into items
  from public.cart_items c
  join public.print_offers o on o.id = c.offer_id
  join public.print_offer_sizes os on os.offer_id = c.offer_id and os.product_id = c.product_id and os.size_id = c.size_id
  join public.print_products p on p.id = c.product_id
  join public.print_sizes z on z.id = c.size_id
  left join public.print_suppliers s on s.id = (os.breakdown->>'supplier_id')::uuid
  left join public.print_costs pc on pc.id = (os.breakdown->>'cost_id')::uuid
  left join public.printile_variants pv on pv.product_id = c.product_id and pv.size_id = c.size_id
    and pv.orientation = public._print_orientation(o.master_w, o.master_h) and pv.color = coalesce(public._print_color(c.product_id, c.frame_color), '')
  where c.buyer_id = p_buyer and c.kind = 'print';
  return jsonb_build_object('cep', regexp_replace(k.cep, '\D', '', 'g'), 'hash', public._cart_ship_hash(p_buyer), 'items', items,
    'printile_key', public._printile_key(), 'me_token', public._me_token(), 'me_sandbox', coalesce(st.me_sandbox, false), 'origin_cep', st.weprint_cep);
end $$;
revoke execute on function public._shipping_context(uuid) from public, anon, authenticated;
grant execute on function public._shipping_context(uuid) to service_role;
grant select, insert on public.shipping_quotes to service_role;

-- ---------- pedido: frete no total ----------
alter table public.checkouts add column if not exists shipping_cents int not null default 0 check (shipping_cents >= 0);
alter table public.checkouts add column if not exists shipping jsonb;
alter table public.print_orders add column if not exists ship jsonb;

drop function if exists public.checkout_create(text, text, text);
create function public.checkout_create(p_site text default null, p_ip text default null, p_ua text default null,
  p_ship uuid default null, p_ship_opt text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare it record; v_ref text; cid uuid; c_ref text; total bigint := 0; summary jsonb := '[]'; n int := 0;
  q public.shipping_quotes; opt jsonb; ship int := 0;
begin
  if not public.is_member() or public.my_role() <> 'buyer' then raise exception 'Só colecionadores compram.' using errcode='P0001'; end if;
  if exists(select 1 from public.cart_view() v where not v.available) then
    raise exception 'Algum item da sacola não está mais disponível. Tire-o para continuar.' using errcode='P0001'; end if;
  if exists(select 1 from public.cart_items where buyer_id = auth.uid() and kind = 'print') then
    select * into q from public.shipping_quotes where id = p_ship and buyer_id = auth.uid();
    if q.id is null or q.expires_at < now() or q.items_hash <> public._cart_ship_hash(auth.uid()) then
      raise exception 'O frete precisa ser recalculado (a sacola, o CEP ou o tempo mudou).' using errcode='P0001'; end if;
    opt := q.options -> coalesce(nullif(p_ship_opt, ''), 'eco');
    if opt is null or coalesce((opt->>'cents')::int, -1) < 0 then raise exception 'Escolha uma opção de frete.' using errcode='P0001'; end if;
    ship := (opt->>'cents')::int;
  end if;
  insert into public.checkouts(buyer_id, total_cents, items) values (auth.uid(), 1, '[]') returning id, ref into cid, c_ref;
  for it in select c.*, w.title, w.image_path, w.price from public.cart_items c join public.works w on w.id = c.work_id
            where c.buyer_id = auth.uid() order by c.created_at for update of c loop
    if it.kind = 'original' then
      v_ref := public.reserve_work(it.work_id, p_ip, p_ua);
      update public.orders set checkout_id = cid, pay_until = (select pay_until from public.checkouts where id = cid) where ref = v_ref;
      total := total + it.price::bigint * 100;
      summary := summary || jsonb_build_object('kind', 'original', 'ref', v_ref, 'title', it.title, 'label', 'Obra original', 'price_cents', it.price::bigint * 100, 'image', it.image_path);
    else
      v_ref := public.buy_print(it.offer_id, it.product_id, it.size_id, it.frame_color);
      update public.print_orders set checkout_id = cid, expires_at = (select pay_until from public.checkouts where id = cid),
        ship = case when supplier_api = 'printile' and opt->'groups'->'printile'->>'quote_id' is not null
                    then jsonb_build_object('quote_id', opt->'groups'->'printile'->>'quote_id', 'at', q.created_at) end
      where ref = v_ref;
      select total + price_cents into total from public.print_orders where ref = v_ref;
      summary := summary || (select jsonb_build_object('kind', 'print', 'ref', v_ref, 'title', it.title,
                                'label', case when p.kind = 'quadro' then po.product_name || ' ' || po.size_label || coalesce(' · moldura ' || lower(po.frame_color), '')
                                              else 'Print ' || po.size_label || ' · ' || po.product_name end,
                                'price_cents', po.price_cents, 'image', it.image_path)
                              from public.print_orders po join public.print_products p on p.id = po.product_id where po.ref = v_ref);
    end if;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Sua sacola está vazia.' using errcode='P0001'; end if;
  update public.checkouts set total_cents = total + ship, items = summary, shipping_cents = ship,
    shipping = case when q.id is not null then opt || jsonb_build_object('option', coalesce(nullif(p_ship_opt, ''), 'eco'), 'cep', q.cep, 'quote', q.id) end
  where id = cid;
  delete from public.cart_items where buyer_id = auth.uid();
  perform public._mp_request_preference(cid, p_site);
  return jsonb_build_object('id', cid, 'ref', c_ref, 'mp', public._mp_token() is not null);
end $$;
revoke execute on function public.checkout_create(text, text, text, uuid, text) from public, anon;
grant execute on function public.checkout_create(text, text, text, uuid, text) to authenticated;

-- Mercado Pago: frete como uma linha a mais
create or replace function public._mp_request_preference(p_checkout uuid, p_site text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.checkouts; tok text := public._mp_token(); site text := public._site(p_site); em text; items jsonb; req bigint;
begin
  if tok is null then return; end if;
  select * into c from public.checkouts where id = p_checkout;
  select email into em from auth.users where id = c.buyer_id;
  select jsonb_agg(jsonb_build_object('id', x->>'ref', 'title', left(x->>'title' || ' · ' || (x->>'label'), 250), 'quantity', 1,
    'currency_id', 'BRL', 'unit_price', round((x->>'price_cents')::numeric / 100, 2),
    'picture_url', case when x->>'image' is not null then 'https://wcdetrugbkgmapeehyxg.supabase.co/storage/v1/object/public/works/' || (x->>'image') end))
  into items from jsonb_array_elements(c.items) x;
  if c.shipping_cents > 0 then
    items := items || jsonb_build_array(jsonb_build_object('id', c.ref || '-FRETE', 'title', left('Frete · ' || coalesce(c.shipping->>'label', 'entrega'), 250),
      'quantity', 1, 'currency_id', 'BRL', 'unit_price', round(c.shipping_cents::numeric / 100, 2)));
  end if;
  req := net.http_post('https://api.mercadopago.com/checkout/preferences',
    jsonb_strip_nulls(jsonb_build_object(
      'items', items, 'external_reference', c.ref,
      'payer', jsonb_build_object('email', em),
      'notification_url', site || '/api/mp/webhook?source_news=webhooks',
      'back_urls', jsonb_build_object('success', site || '/colecionador/pedido/' || c.ref, 'pending', site || '/colecionador/pedido/' || c.ref, 'failure', site || '/colecionador/pedido/' || c.ref),
      'auto_return', 'approved', 'statement_descriptor', 'PONCI', 'payment_methods', jsonb_build_object('installments', 12),
      'expires', true, 'expiration_date_to', to_char(c.pay_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.000"Z"'))),
    '{}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || tok, 'X-Idempotency-Key', c.ref || '-pref'), 20000);
  update public.checkouts set mp_req_id = req, mp_error = null, updated_at = now() where id = c.id;
end $$;

-- Printile: o pedido leva a cotação escolhida enquanto ela vale (30 min); depois disso a Printile recalcula sozinha
create or replace function public._printile_send(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare po public.print_orders; v public.printile_variants; k public.kyc; em text; tok text := public._printile_key(); tkn text;
  nm text; first_n text; last_n text; ph text; req bigint;
begin
  select * into po from public.print_orders where id = p_order for update;
  if po.id is null or po.supplier_api is distinct from 'printile' or po.status <> 'in_production' or po.supplier_order_id is not null or po.supplier_req_id is not null then return; end if;
  if public._is_demo(po.buyer_id) then
    update public.print_orders set supplier_order_id = 'TESTE-' || po.ref, supplier_ref = 'TESTE-' || po.ref, supplier_status = 'synced',
      supplier_error = null, sent_to_supplier_at = now(), supplier_checked_at = now(), updated_at = now() where id = po.id;
    return;
  end if;
  if tok is null then
    update public.print_orders set supplier_error = 'A chave da Printile não está conectada (Admin → Catálogo de prints).', updated_at = now() where id = po.id; return; end if;
  select * into v from public.printile_variants where product_id = po.product_id and size_id = po.size_id and orientation = coalesce(po.orientation, 'v') and color = coalesce(po.frame_color, '');
  if v.variant_id is null then
    update public.print_orders set supplier_error = 'Esta combinação não existe no catálogo da Printile (' || coalesce(po.orientation, 'v') || ' · ' || coalesce(po.frame_color, 'sem cor') || ').', updated_at = now() where id = po.id; return; end if;
  if po.master_path is null then
    update public.print_orders set supplier_error = 'Pedido sem arquivo-mestre.', updated_at = now() where id = po.id; return; end if;
  select * into k from public.kyc where user_id = po.buyer_id;
  select email into em from auth.users where id = po.buyer_id;
  nm := btrim(coalesce(po.ship_to->>'name', k.legal_name, ''));
  first_n := split_part(nm, ' ', 1); last_n := nullif(btrim(substr(nm, length(first_n) + 1)), '');
  ph := regexp_replace(coalesce(po.ship_to->>'phone', k.phone, ''), '\D', '', 'g');
  if length(ph) >= 12 and left(ph, 2) = '55' then ph := substr(ph, 3); end if;
  tkn := coalesce(po.file_token, encode(extensions.gen_random_bytes(24), 'hex'));
  req := net.http_post('https://printile.me/api/public/v1/orders',
    jsonb_strip_nulls(jsonb_build_object(
      'external_id', po.ref,
      'buyer', jsonb_build_object('person_type', 'F', 'first_name', first_n, 'last_name', coalesce(last_n, first_n), 'email', em,
        'phone', nullif(ph, ''), 'cellphone', nullif(ph, ''), 'doc', nullif(regexp_replace(coalesce(k.doc_number, ''), '\D', '', 'g'), '')),
      'shipping_address', jsonb_build_object('cep', regexp_replace(coalesce(po.ship_to->>'cep', ''), '\D', '', 'g'), 'street', po.ship_to->>'street',
        'number', coalesce(nullif(btrim(po.ship_to->>'number'), ''), 'S/N'), 'complement', nullif(btrim(coalesce(po.ship_to->>'complement', '')), ''),
        'neighborhood', po.ship_to->>'district', 'city', po.ship_to->>'city', 'state', upper(coalesce(po.ship_to->>'uf', ''))),
      'shipping', case when po.ship->>'quote_id' is not null and (po.ship->>'at')::timestamptz > now() - interval '28 minutes'
                         and not exists(select 1 from public.print_orders x where x.checkout_id = po.checkout_id and x.id <> po.id and x.supplier_api = 'printile')
                       then jsonb_build_object('mode', 'printile', 'quote_id', po.ship->>'quote_id') else jsonb_build_object('mode', 'printile') end,
      'items', jsonb_build_array(jsonb_build_object('variant_id', v.variant_id, 'quantity', 1, 'external_id', po.ref,
        'art_url', public._print_file_url(po.id, tkn), 'sale_price_cents', po.price_cents)))),
    '{}'::jsonb,
    jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || tok, 'Idempotency-Key', po.ref), 30000);
  update public.print_orders set file_token = tkn, supplier_req_id = req, supplier_error = null, sent_to_supplier_at = now(), updated_at = now() where id = po.id;
end $$;
revoke execute on function public._printile_send(uuid) from public, anon, authenticated;

-- reenviar pelo admin: sem a cotação (ela pode ter sido o motivo da recusa)
create or replace function public.admin_printile_resend(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public._require_admin();
  if not exists(select 1 from public.print_orders where id = p_order and supplier_api = 'printile' and status = 'in_production' and supplier_order_id is null) then
    raise exception 'Só pedidos pagos que ainda não estão na Printile podem ser enviados.' using errcode='P0001'; end if;
  update public.print_orders set supplier_error = null, supplier_req_id = null, ship = null where id = p_order;
  perform public._printile_send(p_order);
end $$;

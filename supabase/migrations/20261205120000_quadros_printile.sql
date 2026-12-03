-- Quadros e pôsteres pela Printile (printile.me), ao lado do fine art.
--
-- * Catálogo: produtos ganham tipo (fineart × quadro), moldura, cores de moldura, se aceitam assinatura e se exigem
--   o formato exato da obra (o quadro não pode cortar a imagem). Cada papel × tamanho × orientação × cor da Printile
--   aponta para a variação deles (printile_variants).
-- * Comprador escolhe tipo, tamanho e cor da moldura; a cor vai da sacola até o pedido.
-- * Pago o pedido, o banco cria a ordem na Printile sozinho (pg_net), com o arquivo-mestre servido por uma Edge
--   Function (print-file) com um token só daquele pedido. Status e rastreio voltam pela consulta à API (webhook do
--   site + verificação periódica): nada é confiado no corpo do aviso.
-- * Quadro não é assinado: vai direto da Printile para o comprador.

-- ---------- catálogo ----------
alter table public.print_suppliers add column if not exists api text;
alter table public.print_suppliers drop constraint if exists print_suppliers_api_ck;
alter table public.print_suppliers add constraint print_suppliers_api_ck check (api is null or api in ('printile'));
alter table public.print_suppliers add column if not exists api_connected_at timestamptz;
alter table public.print_suppliers add column if not exists api_label text;

alter table public.print_products add column if not exists kind text not null default 'fineart';
alter table public.print_products drop constraint if exists print_products_kind_ck;
alter table public.print_products add constraint print_products_kind_ck check (kind in ('fineart','quadro'));
alter table public.print_products add column if not exists frame text not null default 'none';
alter table public.print_products drop constraint if exists print_products_frame_ck;
alter table public.print_products add constraint print_products_frame_ck check (frame in ('none','tradicional','tradicional_vidro'));
alter table public.print_products add column if not exists colors text[] not null default '{}';
alter table public.print_products add column if not exists signable boolean not null default true;
alter table public.print_products add column if not exists aspect_strict boolean not null default false;
alter table public.print_products add column if not exists sort int not null default 100;

create table if not exists public.printile_variants(
  product_id uuid not null references public.print_products on delete cascade,
  size_id uuid not null references public.print_sizes on delete cascade,
  orientation text not null check (orientation in ('v','h','q')),
  color text not null default '',
  variant_id text not null,
  sku text, cost_cents int, weight_g int,
  synced_at timestamptz not null default now(),
  primary key (product_id, size_id, orientation, color)
);
alter table public.printile_variants enable row level security;
drop policy if exists "printile: admin lê variações" on public.printile_variants;
create policy "printile: admin lê variações" on public.printile_variants for select to authenticated using ((select public.is_admin()));

-- tamanhos que cada papel/quadro tem de verdade (com custo vigente), sem mostrar o custo
create or replace function public.print_product_sizes() returns table(product_id uuid, size_id uuid)
language sql stable security definer set search_path='' as $$
  select distinct c.product_id, c.size_id from public.print_costs c
  join public.print_suppliers s on s.id = c.supplier_id and s.active
  join public.print_products p on p.id = c.product_id and p.active
  join public.print_sizes z on z.id = c.size_id and z.active
  where c.ended_at is null and c.valid_from <= current_date and (c.valid_to is null or c.valid_to >= current_date)
    and (public.is_member() or public.is_admin())
$$;
revoke execute on function public.print_product_sizes() from public, anon;
grant execute on function public.print_product_sizes() to authenticated;

-- orientação do arquivo: vertical, horizontal ou quadrado (até 3% de diferença conta como quadrado)
create or replace function public._print_orientation(p_w int, p_h int) returns text language sql immutable set search_path='' as $$
  select case when p_w is null or p_h is null or p_w <= 0 or p_h <= 0 then 'v'
              when abs(p_w - p_h)::numeric / greatest(p_w, p_h) <= 0.03 then 'q'
              when p_w > p_h then 'h' else 'v' end
$$;
-- o formato da obra cabe no tamanho sem cortar? (só para produtos que exigem o formato exato)
create or replace function public._print_aspect_ok(p_product uuid, p_size uuid, p_w int, p_h int) returns boolean
language sql stable security definer set search_path='' as $$
  select not p.aspect_strict or (coalesce(p_w, 0) > 0 and coalesce(p_h, 0) > 0 and
    abs(least(p_w, p_h)::numeric / greatest(p_w, p_h) - least(z.w_cm, z.h_cm) / greatest(z.w_cm, z.h_cm))
      <= 0.03 * least(z.w_cm, z.h_cm) / greatest(z.w_cm, z.h_cm))
  from public.print_products p, public.print_sizes z where p.id = p_product and z.id = p_size
$$;
revoke execute on function public._print_orientation(int, int), public._print_aspect_ok(uuid, uuid, int, int) from public, anon, authenticated;

-- ---------- oferta: até 30 opções, formato e assinatura por produto ----------
create or replace function public.save_print_offer(p_work uuid, p_edition text, p_edition_max int, p_signed boolean, p_numbered boolean,
  p_sizes jsonb, p_master_path text, p_master_w int, p_master_h int) returns uuid
language plpgsql security definer set search_path='' as $$
declare wk public.works; o public.print_offers; v uuid; it jsonb; n int := 0;
begin
  select * into wk from public.works where id = p_work and artist_id = auth.uid();
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  if not public.is_member() then raise exception 'Conta inativa.' using errcode='P0001'; end if;
  if wk.status = 'review' then raise exception 'A obra precisa ser aprovada pela curadoria antes de ter prints.' using errcode='P0001'; end if;
  if wk.reproduction then raise exception 'Esta peça já é uma reprodução (REPROD); prints são feitos a partir de obras originais.' using errcode='P0001'; end if;
  if p_edition not in ('open','limited') then raise exception 'Escolha edição aberta ou limitada.' using errcode='P0001'; end if;
  if p_edition = 'limited' and (p_edition_max is null or p_edition_max < 1 or p_edition_max > 9999) then
    raise exception 'Informe a tiragem máxima da edição limitada (1 a 9999).' using errcode='P0001'; end if;
  if coalesce(p_numbered, false) and p_edition <> 'limited' then raise exception 'Só edição limitada é numerada.' using errcode='P0001'; end if;
  if p_master_path is not null and p_master_path not like auth.uid()::text || '/%' then raise exception 'Arquivo inválido.' using errcode='P0001'; end if;
  if jsonb_typeof(p_sizes) <> 'array' or jsonb_array_length(p_sizes) = 0 then raise exception 'Escolha pelo menos um tamanho.' using errcode='P0001'; end if;
  if jsonb_array_length(p_sizes) > 30 then raise exception 'No máximo 30 opções de papel e tamanho.' using errcode='P0001'; end if;

  select * into o from public.print_offers where work_id = p_work for update;
  if o.id is not null and o.sold_count > 0 then
    if p_edition <> o.edition or coalesce(p_signed, false) <> o.signed or coalesce(p_numbered, false) <> o.numbered then
      raise exception 'Depois da primeira venda, tipo de edição, assinatura e numeração não mudam.' using errcode='P0001'; end if;
    if p_edition = 'limited' and p_edition_max <> o.edition_max then
      raise exception 'Depois da primeira venda, a tiragem da edição limitada não muda.' using errcode='P0001'; end if;
  end if;

  insert into public.print_offers(work_id, artist_id, edition, edition_max, signed, numbered, master_path, master_w, master_h)
  values (p_work, auth.uid(), p_edition, case when p_edition = 'limited' then p_edition_max end, coalesce(p_signed, false), coalesce(p_numbered, false),
          p_master_path, p_master_w, p_master_h)
  on conflict (work_id) do update set edition = excluded.edition, edition_max = excluded.edition_max, signed = excluded.signed,
    numbered = excluded.numbered, master_path = coalesce(excluded.master_path, public.print_offers.master_path),
    master_w = case when excluded.master_path is null then public.print_offers.master_w else excluded.master_w end,
    master_h = case when excluded.master_path is null then public.print_offers.master_h else excluded.master_h end,
    status = 'draft', authorization_id = null, updated_at = now()
  returning id into v;

  delete from public.print_offer_sizes where offer_id = v;
  for it in select * from jsonb_array_elements(p_sizes) loop
    if not exists(select 1 from public.print_products where id = (it->>'product')::uuid and active)
       or not exists(select 1 from public.print_sizes where id = (it->>'size')::uuid and active) then
      raise exception 'Papel ou tamanho indisponível.' using errcode='P0001'; end if;
    insert into public.print_offer_sizes(offer_id, product_id, size_id, artist_fee_cents)
    values (v, (it->>'product')::uuid, (it->>'size')::uuid, (it->>'fee_cents')::int)
    on conflict do nothing;
    n := n + 1;
  end loop;
  return v;
end $$;

create or replace function public._print_terms(p_offer uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare o public.print_offers; wk public.works; s public.commerce_settings := public.commerce_current(); r record; sizes jsonb := '[]'; q jsonb; px numeric;
begin
  select * into o from public.print_offers where id = p_offer;
  select * into wk from public.works where id = o.work_id;
  if o.master_path is null then raise exception 'Envie o arquivo-mestre em alta resolução.' using errcode='P0001'; end if;
  for r in select os.*, p.name pname, p.paper, p.finish, p.min_dpi, p.kind, p.signable, p.aspect_strict, z.label, z.w_cm, z.h_cm
           from public.print_offer_sizes os join public.print_products p on p.id = os.product_id join public.print_sizes z on z.id = os.size_id
           where os.offer_id = p_offer order by p.sort, z.w_cm * z.h_cm, p.name loop
    px := r.min_dpi / 2.54;
    if greatest(o.master_w, o.master_h) < ceil(greatest(r.w_cm, r.h_cm) * px) or least(o.master_w, o.master_h) < ceil(least(r.w_cm, r.h_cm) * px) then
      raise exception 'O arquivo-mestre (% × % px) é pequeno para % em % (mínimo % × % px a % dpi).',
        o.master_w, o.master_h, r.label, r.pname, ceil(greatest(r.w_cm, r.h_cm) * px), ceil(least(r.w_cm, r.h_cm) * px), r.min_dpi using errcode='P0001'; end if;
    if r.kind = 'quadro' and lower(o.master_path) ~ '\.tiff?$' then
      raise exception 'Para quadros e pôsteres, o arquivo-mestre precisa ser JPG ou PNG (TIFF não é aceito pela gráfica).' using errcode='P0001'; end if;
    if not public._print_aspect_ok(r.product_id, r.size_id, o.master_w, o.master_h) then
      raise exception 'O formato da obra não é o de % (% × % cm): % cortaria a imagem. Tire esse tamanho.',
        r.label, replace(r.w_cm::text, '.0', ''), replace(r.h_cm::text, '.0', ''), r.pname using errcode='P0001'; end if;
    q := public._print_price(public._print_best_cost(r.product_id, r.size_id), o.signed and r.signable, r.artist_fee_cents, s);
    sizes := sizes || jsonb_build_object('product', r.product_id, 'size', r.size_id, 'product_name', r.pname, 'paper', r.paper, 'finish', r.finish,
      'kind', r.kind, 'signable', r.signable,
      'label', r.label, 'w_cm', r.w_cm, 'h_cm', r.h_cm, 'artist_fee', r.artist_fee_cents, 'price', q->'final', 'quote', q);
  end loop;
  if jsonb_array_length(sizes) = 0 then raise exception 'Escolha pelo menos um tamanho.' using errcode='P0001'; end if;
  return jsonb_build_object('work', jsonb_build_object('id', wk.id, 'no', wk.no, 'title', wk.title, 'year', wk.year),
    'edition', o.edition, 'edition_max', o.edition_max, 'signed', o.signed, 'numbered', o.numbered,
    'master', jsonb_build_object('path', o.master_path, 'w', o.master_w, 'h', o.master_h), 'settings_id', s.id, 'sizes', sizes);
end $$;

create or replace function public._print_auth_body(t jsonb, p_artist uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare ap public.profiles; k public.kyc; lines text := ''; z jsonb; quadros boolean := false;
begin
  select * into ap from public.profiles where id = p_artist;
  select * into k from public.kyc where user_id = p_artist;
  for z in select * from jsonb_array_elements(t->'sizes') loop
    lines := lines || format(E'- %s, %s (%s × %s cm): remuneração de %s por exemplar; preço ao comprador %s.%s\n',
      z->>'product_name', z->>'label', replace(z->>'w_cm', '.', ','), replace(z->>'h_cm', '.', ','),
      public._brl_cents((z->>'artist_fee')::bigint), public._brl_cents((z->>'price')::bigint),
      case when z->>'kind' = 'quadro' then ' Pronto para pendurar, enviado direto da gráfica, sem assinatura.' else '' end);
    quadros := quadros or z->>'kind' = 'quadro';
  end loop;
  return format(E'# Autorização de reprodução\n\n'
    'Eu, %s, membro %s, autor(a) da obra **%s** (%s), registrada na rede PONCI sob o nº %s, autorizo a PONCI a produzir, '
    'por meio de gráficas homologadas, e a vender reproduções impressas dessa obra exclusivamente nas condições abaixo.\n\n'
    '## Condições\n\n'
    '- Edição: %s.\n'
    '- %s\n'
    '- Arquivo-mestre fornecido por mim: %s × %s px.\n\n'
    '## Papéis, tamanhos e valores\n\n%s\n'
    '## Compromissos\n\n'
    '1. A reprodução é feita sem cortes nem alterações da imagem; cada exemplar é vendido como reprodução, nunca como original.\n'
    '2. A produção de cada exemplar só começa depois do pagamento confirmado.\n'
    '3. Em edição limitada, a PONCI controla a numeração e não produz exemplares além da tiragem.\n'
    '4. Esta autorização não transfere direitos autorais: autorizo apenas estas reproduções, nestas condições. '
    'Qualquer mudança exige nova autorização; posso pausar a venda a qualquer momento, sem afetar exemplares já vendidos.\n'
    '5. A certificação da PONCI não substitui esta autorização nem a documentação dos direitos.\n%s',
    case when k.legal_name is null or lower(btrim(k.legal_name)) = lower(btrim(ap.display_name)) then ap.display_name
         else k.legal_name || ' (' || ap.display_name || ')' end, ap.member_code, t->'work'->>'title', t->'work'->>'year', t->'work'->>'no',
    case when t->>'edition' = 'limited' then format('limitada, tiragem máxima de %s exemplares somando todos os tamanhos', t->>'edition_max') else 'aberta, sem limite de exemplares' end,
    case when (t->>'signed')::boolean and (t->>'numbered')::boolean then 'Cada exemplar em papel fine art é assinado e numerado por mim antes do envio.'
         when (t->>'signed')::boolean then 'Cada exemplar em papel fine art é assinado por mim antes do envio.'
         else 'Exemplares sem assinatura, enviados direto da gráfica ao comprador.' end,
    t->'master'->>'w', t->'master'->>'h', lines,
    case when quadros then E'6. Para quadros e pôsteres, autorizo que meu arquivo-mestre seja enviado à gráfica homologada só para produzir cada exemplar vendido.\n' else '' end);
end $$;
revoke execute on function public._print_terms(uuid), public._print_auth_body(jsonb, uuid) from public, anon, authenticated;

create or replace function public.print_quote(p_product uuid, p_size uuid, p_signed boolean, p_fee_cents int) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not (public.is_admin() or (public.is_member() and public.my_role() = 'artist')) then
    raise exception 'Acesso restrito.' using errcode='42501'; end if;
  return public._print_price(public._print_best_cost(p_product, p_size),
           coalesce(p_signed, false) and coalesce((select signable from public.print_products where id = p_product), true),
           p_fee_cents, public.commerce_current()) - 'cost_id' - 'supplier_id';
end $$;

-- ---------- o que o comprador vê ----------
drop function if exists public.work_print_options(uuid);
create function public.work_print_options(p_work uuid)
returns table(offer_id uuid, edition text, edition_max int, remaining int, signed boolean, numbered boolean,
              product_id uuid, product_name text, paper text, finish text, size_id uuid, label text, w_cm numeric, h_cm numeric, price_cents int,
              kind text, frame text, colors text[], sort int)
language sql stable security definer set search_path='' as $$
  select o.id, o.edition, o.edition_max, case when o.edition = 'limited' then o.edition_max - o.sold_count - public._print_held(o.id) end,
         o.signed and p.signable, o.numbered and p.signable,
         p.id, p.name, p.paper, p.finish, z.id, z.label, z.w_cm, z.h_cm, os.price_cents, p.kind, p.frame, p.colors, p.sort
  from public.print_offers o
  join public.works wk on wk.id = o.work_id and wk.status <> 'review'
  join public.print_offer_sizes os on os.offer_id = o.id and os.price_cents is not null
  join public.print_products p on p.id = os.product_id
  join public.print_sizes z on z.id = os.size_id
  where o.work_id = p_work and o.status = 'active' and public.is_member()
    and (o.edition = 'open' or o.sold_count + public._print_held(o.id) < o.edition_max)
  order by p.sort, p.name, z.w_cm * z.h_cm
$$;
revoke execute on function public.work_print_options(uuid) from public, anon;
grant execute on function public.work_print_options(uuid) to authenticated;

-- ---------- sacola: cor da moldura ----------
alter table public.cart_items add column if not exists frame_color text;
drop index if exists public.cart_items_uq;
create unique index cart_items_uq on public.cart_items(buyer_id, kind, work_id, coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(size_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(frame_color, ''));

-- cor válida para o produto (sem cor quando o produto não tem moldura); devolve a cor normalizada
create or replace function public._print_color(p_product uuid, p_color text) returns text
language plpgsql stable security definer set search_path='' as $$
declare cs text[]; c text := nullif(btrim(coalesce(p_color, '')), '');
begin
  select colors into cs from public.print_products where id = p_product;
  if coalesce(cardinality(cs), 0) = 0 then return null; end if;
  if c is null then return cs[1]; end if;
  select x into c from unnest(cs) x where lower(x) = lower(c);
  if c is null then raise exception 'Escolha uma das cores de moldura: %.', array_to_string(cs, ', ') using errcode='P0001'; end if;
  return c;
end $$;
revoke execute on function public._print_color(uuid, text) from public, anon, authenticated;

drop function if exists public.cart_add(text, uuid, uuid, uuid);
create function public.cart_add(p_kind text, p_work uuid, p_product uuid default null, p_size uuid default null, p_color text default null) returns int
language plpgsql security definer set search_path='' as $$
declare wk public.works; o public.print_offers; n int; c text;
begin
  if not public.is_member() or public.my_role() <> 'buyer' then raise exception 'Só colecionadores compram.' using errcode='P0001'; end if;
  select * into wk from public.works where id = p_work;
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  if p_kind = 'original' then
    if wk.status <> 'published' then raise exception 'O original não está disponível.' using errcode='P0001'; end if;
    insert into public.cart_items(buyer_id, kind, work_id) values (auth.uid(), 'original', p_work) on conflict do nothing;
  elsif p_kind = 'print' then
    select * into o from public.print_offers where work_id = p_work and status = 'active';
    if o.id is null or not exists(select 1 from public.print_offer_sizes where offer_id = o.id and product_id = p_product and size_id = p_size and price_cents is not null) then
      raise exception 'Este print não está disponível.' using errcode='P0001'; end if;
    if public._is_demo(o.artist_id) and not public._is_demo(auth.uid()) then
      raise exception 'Esta é uma obra de demonstração: o print é só um exemplo e não pode ser comprado.' using errcode='P0001'; end if;
    c := public._print_color(p_product, p_color);
    insert into public.cart_items(buyer_id, kind, work_id, offer_id, product_id, size_id, frame_color) values (auth.uid(), 'print', p_work, o.id, p_product, p_size, c) on conflict do nothing;
  else raise exception 'Item inválido.' using errcode='P0001'; end if;
  select count(*) into n from public.cart_items where buyer_id = auth.uid();
  if n > 10 then raise exception 'A sacola aceita até 10 itens.' using errcode='P0001'; end if;
  return n;
end $$;
revoke execute on function public.cart_add(text, uuid, uuid, uuid, text) from public, anon;
grant execute on function public.cart_add(text, uuid, uuid, uuid, text) to authenticated;

create or replace function public.cart_view()
returns table(id uuid, kind text, work_id uuid, slug text, title text, artist_name text, image_path text, img_w int, img_h int,
              label text, price_cents bigint, available boolean, note text)
language sql stable security definer set search_path='' as $$
  select c.id, c.kind, w.id, w.slug, w.title, ap.display_name, w.image_path, w.img_w, w.img_h,
    case when c.kind = 'original' then 'Obra original · ' || w.h || ' × ' || w.w || ' cm'
         when p.kind = 'quadro' then p.name || ' · ' || z.label || ' cm' || coalesce(' · moldura ' || lower(c.frame_color), '')
         else 'Print · ' || z.label || ' · ' || p.name end,
    case when c.kind = 'original' then w.price::bigint * 100 else os.price_cents::bigint end,
    case when c.kind = 'original' then w.status = 'published'
         else o.status = 'active' and os.price_cents is not null and (o.edition = 'open' or o.sold_count + public._print_held(o.id) < o.edition_max) end,
    case when c.kind = 'original' and w.status <> 'published' then 'Alguém comprou antes.'
         when c.kind = 'print' and (o.status is distinct from 'active' or os.price_cents is null) then 'Este print saiu de venda.'
         when c.kind = 'print' and o.edition = 'limited' and o.sold_count + public._print_held(o.id) >= o.edition_max then 'Edição esgotada.'
         when c.kind = 'print' and o.edition = 'limited' then 'Edição limitada · restam ' || (o.edition_max - o.sold_count - public._print_held(o.id))
         else null end
  from public.cart_items c
  join public.works w on w.id = c.work_id
  join public.profiles ap on ap.id = w.artist_id
  left join public.print_offers o on o.id = c.offer_id
  left join public.print_offer_sizes os on os.offer_id = c.offer_id and os.product_id = c.product_id and os.size_id = c.size_id
  left join public.print_products p on p.id = c.product_id
  left join public.print_sizes z on z.id = c.size_id
  where c.buyer_id = auth.uid()
  order by c.created_at
$$;

-- ---------- pedido de print: cor, formato, arquivo e Printile ----------
alter table public.print_orders add column if not exists frame_color text;
alter table public.print_orders add column if not exists orientation text;
alter table public.print_orders add column if not exists master_path text;
alter table public.print_orders add column if not exists supplier_api text;
alter table public.print_orders add column if not exists file_token text;
alter table public.print_orders add column if not exists supplier_req_id bigint;
alter table public.print_orders add column if not exists supplier_order_id text;
alter table public.print_orders add column if not exists supplier_status text;
alter table public.print_orders add column if not exists supplier_error text;
alter table public.print_orders add column if not exists supplier_check_req_id bigint;
alter table public.print_orders add column if not exists supplier_checked_at timestamptz;

drop function if exists public.buy_print(uuid, uuid, uuid);
create function public.buy_print(p_offer uuid, p_product uuid, p_size uuid, p_color text default null) returns text
language plpgsql security definer set search_path='' as $$
declare o public.print_offers; os public.print_offer_sizes; k public.kyc; pr public.print_products; z public.print_sizes; v_ref text; c text; api text;
begin
  if not public.is_member() then raise exception 'Conta inativa.' using errcode='P0001'; end if;
  select * into o from public.print_offers where id = p_offer for update;
  if o.id is null or o.status <> 'active' then raise exception 'Este print não está à venda agora.' using errcode='P0001'; end if;
  if o.artist_id = auth.uid() then raise exception 'Você não pode comprar print da própria obra.' using errcode='P0001'; end if;
  select * into os from public.print_offer_sizes where offer_id = p_offer and product_id = p_product and size_id = p_size and price_cents is not null;
  if os.offer_id is null then raise exception 'Papel ou tamanho indisponível.' using errcode='P0001'; end if;
  select * into k from public.kyc where user_id = auth.uid();
  if k.user_id is null or k.completed_at is null or coalesce(k.cep, '') = '' or coalesce(k.street, '') = '' or coalesce(k.city, '') = '' then
    raise exception 'Complete seu cadastro com o endereço de entrega antes de comprar.' using errcode='P0001'; end if;
  if o.edition = 'limited' and o.sold_count + public._print_held(o.id) >= o.edition_max then
    raise exception 'Esta edição esgotou.' using errcode='P0001'; end if;
  if exists(select 1 from public.print_orders where buyer_id = auth.uid() and offer_id = o.id and status = 'awaiting_payment' and expires_at > now()
            and product_id = p_product and size_id = p_size and coalesce(frame_color, '') = coalesce(public._print_color(p_product, p_color), '')) then
    raise exception 'Você já tem um pedido deste print aguardando pagamento. Veja em Meus pedidos.' using errcode='P0001'; end if;
  select * into pr from public.print_products where id = p_product;
  select * into z from public.print_sizes where id = p_size;
  c := public._print_color(p_product, p_color);
  select s.api into api from public.print_suppliers s where s.id = (os.breakdown->>'supplier_id')::uuid;
  insert into public.print_orders(offer_id, work_id, artist_id, buyer_id, product_id, size_id, product_name, size_label, w_cm, h_cm,
    price_cents, artist_fee_cents, breakdown, supplier_id, edition, edition_max, signed, numbered, ship_to,
    frame_color, orientation, master_path, supplier_api)
  values (o.id, o.work_id, o.artist_id, auth.uid(), p_product, p_size, pr.name, z.label, z.w_cm, z.h_cm,
    os.price_cents, os.artist_fee_cents, os.breakdown, (os.breakdown->>'supplier_id')::uuid, o.edition, o.edition_max, o.signed and pr.signable, o.numbered and pr.signable,
    jsonb_build_object('name', k.legal_name, 'phone', k.phone, 'cep', k.cep, 'street', k.street, 'number', k.number, 'complement', k.complement,
      'district', k.district, 'city', k.city, 'uf', k.uf),
    c, public._print_orientation(o.master_w, o.master_h), o.master_path, api)
  returning ref into v_ref;
  return v_ref;
end $$;
revoke execute on function public.buy_print(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.buy_print(uuid, uuid, uuid, text) to authenticated;

-- o pedido único passa a cor da moldura adiante
create or replace function public.checkout_create(p_site text default null, p_ip text default null, p_ua text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare it record; v_ref text; cid uuid; c_ref text; total bigint := 0; summary jsonb := '[]'; n int := 0;
begin
  if not public.is_member() or public.my_role() <> 'buyer' then raise exception 'Só colecionadores compram.' using errcode='P0001'; end if;
  if exists(select 1 from public.cart_view() v where not v.available) then
    raise exception 'Algum item da sacola não está mais disponível. Tire-o para continuar.' using errcode='P0001'; end if;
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
      update public.print_orders set checkout_id = cid, expires_at = (select pay_until from public.checkouts where id = cid) where ref = v_ref;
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
  update public.checkouts set total_cents = total, items = summary where id = cid;
  delete from public.cart_items where buyer_id = auth.uid();
  perform public._mp_request_preference(cid, p_site);
  return jsonb_build_object('id', cid, 'ref', c_ref, 'mp', public._mp_token() is not null);
end $$;

-- ---------- Printile: chave, envio e acompanhamento ----------
create or replace function public._printile_key() returns text language sql stable security definer set search_path='' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'printile_api_key' limit 1
$$;
revoke execute on function public._printile_key() from public, anon, authenticated;

create or replace function public._print_file_url(p_order uuid, p_token text) returns text language sql immutable set search_path='' as $$
  select 'https://wcdetrugbkgmapeehyxg.supabase.co/functions/v1/print-file?o=' || p_order || '&t=' || p_token
$$;
revoke execute on function public._print_file_url(uuid, text) from public, anon, authenticated;

-- monta e envia a ordem para a Printile (idempotente pelo número PRT-)
create or replace function public._printile_send(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare po public.print_orders; v public.printile_variants; k public.kyc; em text; tok text := public._printile_key(); tkn text;
  nm text; first_n text; last_n text; ph text; req bigint;
begin
  select * into po from public.print_orders where id = p_order for update;
  if po.id is null or po.supplier_api is distinct from 'printile' or po.status <> 'in_production' or po.supplier_order_id is not null or po.supplier_req_id is not null then return; end if;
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
      'shipping', jsonb_build_object('mode', 'printile'),
      'items', jsonb_build_array(jsonb_build_object('variant_id', v.variant_id, 'quantity', 1, 'external_id', po.ref,
        'art_url', public._print_file_url(po.id, tkn), 'sale_price_cents', po.price_cents)))),
    '{}'::jsonb,
    jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || tok, 'Idempotency-Key', po.ref), 30000);
  update public.print_orders set file_token = tkn, supplier_req_id = req, supplier_error = null, sent_to_supplier_at = now(), updated_at = now() where id = po.id;
end $$;
revoke execute on function public._printile_send(uuid) from public, anon, authenticated;

-- pago: numera, entra em produção e, se for da Printile, já vai para lá
create or replace function public._print_confirm(p_order uuid) returns int
language plpgsql security definer set search_path='' as $$
declare po public.print_orders; o public.print_offers; v_no int;
begin
  select * into po from public.print_orders where id = p_order for update;
  if po.id is null or po.status <> 'awaiting_payment' then raise exception 'Pedido não está aguardando pagamento.' using errcode='P0001'; end if;
  select * into o from public.print_offers where id = po.offer_id for update;
  if o.edition = 'limited' then
    if o.sold_count >= o.edition_max then raise exception 'A edição esgotou: cancele este pedido e devolva o valor.' using errcode='P0001'; end if;
    v_no := o.sold_count + 1;
  end if;
  update public.print_offers set sold_count = sold_count + 1, updated_at = now() where id = o.id;
  update public.print_orders set status = 'in_production', paid_at = now(), edition_no = v_no, updated_at = now() where id = po.id;
  if po.supplier_api = 'printile' then perform public._printile_send(po.id); end if;
  return v_no;
end $$;
revoke execute on function public._print_confirm(uuid) from public, anon, authenticated;

-- lê as respostas da Printile (criação da ordem e consultas de status) e aplica
create or replace function public._printile_collect() returns int
language plpgsql security definer set search_path='' as $$
declare po public.print_orders; h record; j jsonb; d jsonb; st text; n int := 0; car text;
begin
  -- criação da ordem
  for po in select * from public.print_orders where supplier_req_id is not null order by updated_at limit 50 for update skip locked loop
    select * into h from net._http_response where id = po.supplier_req_id;
    continue when h.id is null;
    begin j := h.content::jsonb; exception when others then j := null; end;
    d := j->'data';
    if h.status_code between 200 and 299 and d ? 'id' then
      update public.print_orders set supplier_order_id = d->>'id', supplier_ref = coalesce(d->>'number', supplier_ref), supplier_status = d->>'status',
        supplier_req_id = null, supplier_error = case when jsonb_array_length(coalesce(j->'warnings', '[]')) > 0 then left('Aviso da Printile: ' || (j->'warnings')::text, 300) end,
        supplier_checked_at = now(), updated_at = now() where id = po.id;
      n := n + 1;
    else
      update public.print_orders set supplier_req_id = null, updated_at = now(),
        supplier_error = left('Printile recusou (' || coalesce(h.status_code::text, 'sem resposta') || '): ' || coalesce(j->'error'->>'message', j->>'message', h.error_msg, h.content, ''), 300)
      where id = po.id;
    end if;
  end loop;
  -- consultas de status
  for po in select * from public.print_orders where supplier_check_req_id is not null order by updated_at limit 50 for update skip locked loop
    select * into h from net._http_response where id = po.supplier_check_req_id;
    continue when h.id is null;
    begin j := h.content::jsonb; exception when others then j := null; end;
    d := j->'data';
    if h.status_code = 200 and d ? 'status' then
      st := d->>'status';
      car := coalesce(nullif(d->>'carrier', ''), nullif(d->'shipping'->>'carrier', ''), nullif(d->>'shipping_carrier', ''), 'Transportadora');
      update public.print_orders set supplier_status = st, supplier_check_req_id = null, supplier_checked_at = now(), updated_at = now(),
        supplier_error = case when st in ('cancelled','failed','pausado','pending') then 'Printile: pedido ' || st || '. Confira no painel da Printile.' else null end,
        status = case when st = 'shipped' and status = 'in_production' then 'shipped'
                      when st = 'delivered' and status in ('in_production','shipped') then 'delivered' else status end,
        tracking_code = coalesce(nullif(d->>'tracking_code', ''), tracking_code),
        carrier = case when st in ('shipped','delivered') then coalesce(carrier, left(car, 60)) else carrier end,
        shipped_at = case when st in ('shipped','delivered') then coalesce(shipped_at, now()) else shipped_at end,
        delivered_at = case when st = 'delivered' then coalesce(delivered_at, now()) else delivered_at end
      where id = po.id;
      n := n + 1;
    else
      update public.print_orders set supplier_check_req_id = null, supplier_checked_at = now(), updated_at = now() where id = po.id;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public._printile_collect() from public, anon, authenticated;

-- pede o status de uma ordem na Printile
create or replace function public._printile_check(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare tok text := public._printile_key(); po public.print_orders;
begin
  select * into po from public.print_orders where id = p_order for update;
  if tok is null or po.supplier_order_id is null or po.supplier_check_req_id is not null then return; end if;
  update public.print_orders set supplier_check_req_id = net.http_get('https://printile.me/api/public/v1/orders/' || po.supplier_order_id, '{}'::jsonb,
    jsonb_build_object('Authorization', 'Bearer ' || tok), 20000), supplier_checked_at = now() where id = po.id;
end $$;
revoke execute on function public._printile_check(uuid) from public, anon, authenticated;

-- verificação periódica (a cada 2 h por pedido em andamento)
create or replace function public._printile_poll() returns void
language plpgsql security definer set search_path='' as $$
declare r record;
begin
  for r in select id from public.print_orders where supplier_api = 'printile' and supplier_order_id is not null and supplier_check_req_id is null
             and status in ('in_production','shipped') and (supplier_checked_at is null or supplier_checked_at < now() - interval '2 hours')
           order by supplier_checked_at nulls first limit 20 loop
    perform public._printile_check(r.id);
  end loop;
end $$;
revoke execute on function public._printile_poll() from public, anon, authenticated;

-- aviso (webhook) da Printile: só serve de gatilho para consultar a API
create or replace function public.printile_notify(p_ref text) returns void
language plpgsql security definer set search_path='' as $$
declare v uuid; r text := left(btrim(coalesce(p_ref, '')), 80);
begin
  if r = '' or r !~ '^[A-Za-z0-9-]+$' then return; end if;
  if (select count(*) from public.print_orders where supplier_checked_at > now() - interval '1 minute') >= 60 then return; end if;
  select id into v from public.print_orders where supplier_api = 'printile' and (supplier_order_id = r or supplier_ref = r or ref = r)
    and (supplier_checked_at is null or supplier_checked_at < now() - interval '15 seconds') limit 1;
  if v is not null then perform public._printile_check(v); end if;
end $$;
revoke execute on function public.printile_notify(text) from public;
grant execute on function public.printile_notify(text) to anon, authenticated;

-- admin: conectar a chave e reenviar
create or replace function public.admin_printile_set_key(p_key text, p_label text default null) returns int
language plpgsql security definer set search_path='' as $$
declare v uuid; r record; n int := 0;
begin
  perform public._require_admin();
  if p_key is null or btrim(p_key) !~ '^prtl_[A-Za-z0-9_]{10,}$' then raise exception 'Chave inválida: ela começa com prtl_.' using errcode='P0001'; end if;
  select id into v from vault.secrets where name = 'printile_api_key';
  if v is null then perform vault.create_secret(btrim(p_key), 'printile_api_key', 'Printile · PONCI');
  else perform vault.update_secret(v, btrim(p_key)); end if;
  update public.print_suppliers set api_connected_at = now(), api_label = left(coalesce(p_label, ''), 120) where api = 'printile';
  -- pedidos pagos que esperavam a chave seguem agora
  for r in select id from public.print_orders where supplier_api = 'printile' and status = 'in_production' and supplier_order_id is null and supplier_req_id is null loop
    update public.print_orders set supplier_error = null where id = r.id;
    perform public._printile_send(r.id); n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.admin_printile_resend(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public._require_admin();
  if not exists(select 1 from public.print_orders where id = p_order and supplier_api = 'printile' and status = 'in_production' and supplier_order_id is null) then
    raise exception 'Só pedidos pagos que ainda não estão na Printile podem ser enviados.' using errcode='P0001'; end if;
  update public.print_orders set supplier_error = null, supplier_req_id = null where id = p_order;
  perform public._printile_send(p_order);
end $$;

create or replace function public.admin_printile_check(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public._require_admin();
  perform public._printile_check(p_order);
end $$;

create or replace function public.printile_ready() returns boolean language sql stable security definer set search_path='' as $$
  select public.is_admin() and public._printile_key() is not null
$$;
revoke execute on function public.admin_printile_set_key(text, text), public.admin_printile_resend(uuid), public.admin_printile_check(uuid), public.printile_ready() from public, anon;
grant execute on function public.admin_printile_set_key(text, text), public.admin_printile_resend(uuid), public.admin_printile_check(uuid), public.printile_ready() to authenticated;

-- o disparador dos pagamentos também cuida da Printile (cada parte isolada: uma falha não trava as outras)
create or replace function public.pay_tick() returns void
language plpgsql security definer set search_path='' as $$
declare r record;
begin
  update public.pay_settings set last_tick_at = now() where id = 1;
  for r in select id from public.checkouts where mp_req_id is not null and mp_init_point is null and mp_error is null loop
    perform public._mp_pref_collect(r.id);
  end loop;
  perform public._mp_collect();
  with x as (update public.checkouts set status = 'expired', updated_at = now() where status = 'awaiting_payment' and pay_until < now() returning id)
  update public.print_orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Pagamento não feito em 3 dias.', updated_at = now()
  where checkout_id in (select id from x) and status = 'awaiting_payment';
  perform public.expire_unpaid_orders();
  begin perform public._printile_collect(); perform public._printile_poll();
  exception when others then update public.pay_settings set last_message = left('Printile: ' || sqlerrm, 300) where id = 1; end;
end $$;
revoke execute on function public.pay_tick() from public, anon, authenticated;

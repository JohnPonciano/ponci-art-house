-- Recorte para quadros: quando o formato da obra não é o do tamanho do quadro (2:3, 3:4 ou quadrado), a artista recorta
-- a obra nesse formato e escolhe a melhor parte. O recorte é feito no navegador, sobre o arquivo em alta, e vira um
-- arquivo próprio no cofre (print-masters). Fica guardado na obra, um por formato: works.print_crops
--   { "0.750": { "path", "w", "h", "x", "y", "cw", "ch" } }   (x, y, cw, ch: fração da imagem original, para a prévia)
-- Mudar um recorte tira os prints de venda até a artista autorizar de novo. A autorização diz que vale o recorte dela.

alter table public.works add column if not exists print_crops jsonb not null default '{}';

create or replace function public._print_ratio_key(p_w numeric, p_h numeric) returns text language sql immutable set search_path='' as $$
  select to_char(round(least(p_w, p_h) / nullif(greatest(p_w, p_h), 0), 3), 'FM0.000')
$$;
revoke execute on function public._print_ratio_key(numeric, numeric) from public, anon, authenticated;

create or replace function public.set_print_crop(p_work uuid, p_key text, p_crop jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare wk public.works; k text := btrim(coalesce(p_key, '')); r numeric;
begin
  select * into wk from public.works where id = p_work and artist_id = auth.uid() for update;
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  if k !~ '^(0\.[0-9]{3}|1\.000)$' then raise exception 'Formato inválido.' using errcode='P0001'; end if;
  if not exists(select 1 from public.print_sizes z where z.active and public._print_ratio_key(z.w_cm, z.h_cm) = k) then
    raise exception 'Nenhum tamanho usa esse formato.' using errcode='P0001'; end if;
  if p_crop is null then
    update public.works set print_crops = print_crops - k where id = wk.id;
  else
    if coalesce(p_crop->>'path', '') not like auth.uid()::text || '/%' then raise exception 'Arquivo inválido.' using errcode='P0001'; end if;
    if coalesce((p_crop->>'w')::int, 0) <= 0 or coalesce((p_crop->>'h')::int, 0) <= 0 then raise exception 'Recorte inválido.' using errcode='P0001'; end if;
    r := least((p_crop->>'w')::numeric, (p_crop->>'h')::numeric) / greatest((p_crop->>'w')::numeric, (p_crop->>'h')::numeric);
    if abs(r - k::numeric) > 0.03 * k::numeric then raise exception 'O recorte não está no formato escolhido.' using errcode='P0001'; end if;
    if (p_crop->>'x')::numeric not between 0 and 1 or (p_crop->>'y')::numeric not between 0 and 1
       or (p_crop->>'cw')::numeric not between 0.01 and 1 or (p_crop->>'ch')::numeric not between 0.01 and 1 then
      raise exception 'Recorte inválido.' using errcode='P0001'; end if;
    update public.works set print_crops = print_crops || jsonb_build_object(k, jsonb_build_object(
      'path', p_crop->>'path', 'w', (p_crop->>'w')::int, 'h', (p_crop->>'h')::int,
      'x', round((p_crop->>'x')::numeric, 4), 'y', round((p_crop->>'y')::numeric, 4), 'cw', round((p_crop->>'cw')::numeric, 4), 'ch', round((p_crop->>'ch')::numeric, 4)))
    where id = wk.id;
  end if;
  -- prints à venda voltam a rascunho: o recorte muda o que a artista autorizou
  update public.print_offers set status = 'draft', authorization_id = null, updated_at = now() where work_id = wk.id and status = 'active';
end $$;
revoke execute on function public.set_print_crop(uuid, text, jsonb) from public, anon;
grant execute on function public.set_print_crop(uuid, text, jsonb) to authenticated;

create or replace function public._print_terms(p_offer uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare o public.print_offers; wk public.works; s public.commerce_settings := public.commerce_current(); r record; sizes jsonb := '[]'; q jsonb; px numeric; cr jsonb; fw int; fh int;
begin
  select * into o from public.print_offers where id = p_offer;
  select * into wk from public.works where id = o.work_id;
  if o.master_path is null then raise exception 'Envie o arquivo-mestre em alta resolução.' using errcode='P0001'; end if;
  for r in select os.*, p.name pname, p.paper, p.finish, p.min_dpi, p.kind, p.signable, p.aspect_strict, z.label, z.w_cm, z.h_cm
           from public.print_offer_sizes os join public.print_products p on p.id = os.product_id join public.print_sizes z on z.id = os.size_id
           where os.offer_id = p_offer order by p.sort, z.w_cm * z.h_cm, p.name loop
    -- formato: quadro exige o formato do tamanho; se a obra não tem, usa o recorte que a artista definiu
    cr := null; fw := o.master_w; fh := o.master_h;
    if not public._print_aspect_ok(r.product_id, r.size_id, o.master_w, o.master_h) then
      cr := wk.print_crops -> public._print_ratio_key(r.w_cm, r.h_cm);
      if cr is null then
        raise exception 'A obra não tem o formato de % (% × % cm). Recorte a obra nesse formato na seção de prints, ou tire esse tamanho.',
          r.label, replace(r.w_cm::text, '.0', ''), replace(r.h_cm::text, '.0', '') using errcode='P0001'; end if;
      fw := (cr->>'w')::int; fh := (cr->>'h')::int;
    end if;
    px := r.min_dpi / 2.54;
    if greatest(fw, fh) < ceil(greatest(r.w_cm, r.h_cm) * px) or least(fw, fh) < ceil(least(r.w_cm, r.h_cm) * px) then
      raise exception 'O arquivo% (% × % px) é pequeno para % em % (mínimo % × % px a % dpi).',
        case when cr is null then '-mestre' else ' recortado' end, fw, fh, r.label, r.pname, ceil(greatest(r.w_cm, r.h_cm) * px), ceil(least(r.w_cm, r.h_cm) * px), r.min_dpi using errcode='P0001'; end if;
    if r.kind = 'quadro' and lower(o.master_path) ~ '\.tiff?$' then
      raise exception 'Para quadros e pôsteres, o arquivo-mestre precisa ser JPG ou PNG (TIFF não é aceito pela gráfica).' using errcode='P0001'; end if;

    q := public._print_price(public._print_best_cost(r.product_id, r.size_id), o.signed and r.signable, r.artist_fee_cents, s);
    sizes := sizes || jsonb_build_object('product', r.product_id, 'size', r.size_id, 'product_name', r.pname, 'paper', r.paper, 'finish', r.finish,
      'kind', r.kind, 'signable', r.signable, 'crop', case when cr is not null then cr - 'path' end,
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
      case when z->>'kind' = 'quadro' then ' Pronto para pendurar, enviado direto da gráfica, sem assinatura.' || case when z ? 'crop' and z->'crop' <> 'null'::jsonb then ' Usa o recorte que eu defini para este formato.' else '' end else '' end);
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
    '1. A reprodução é feita sem alterações da imagem e sem cortes além dos recortes que eu mesmo defini para quadros; cada exemplar é vendido como reprodução, nunca como original.\n'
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


create or replace function public.buy_print(p_offer uuid, p_product uuid, p_size uuid, p_color text default null) returns text
language plpgsql security definer set search_path='' as $$
declare o public.print_offers; os public.print_offer_sizes; k public.kyc; pr public.print_products; z public.print_sizes; v_ref text; c text; api text; cr jsonb; mp text; mw int; mh int;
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
  -- quadro num formato diferente do da obra: usa o recorte da artista
  mp := o.master_path; mw := o.master_w; mh := o.master_h;
  if not public._print_aspect_ok(p_product, p_size, o.master_w, o.master_h) then
    select w.print_crops -> public._print_ratio_key(z.w_cm, z.h_cm) into cr from public.works w where w.id = o.work_id;
    if cr is null then raise exception 'Este tamanho não está disponível agora.' using errcode='P0001'; end if;
    mp := cr->>'path'; mw := (cr->>'w')::int; mh := (cr->>'h')::int;
  end if;
  select s.api into api from public.print_suppliers s where s.id = (os.breakdown->>'supplier_id')::uuid;
  insert into public.print_orders(offer_id, work_id, artist_id, buyer_id, product_id, size_id, product_name, size_label, w_cm, h_cm,
    price_cents, artist_fee_cents, breakdown, supplier_id, edition, edition_max, signed, numbered, ship_to,
    frame_color, orientation, master_path, supplier_api)
  values (o.id, o.work_id, o.artist_id, auth.uid(), p_product, p_size, pr.name, z.label, z.w_cm, z.h_cm,
    os.price_cents, os.artist_fee_cents, os.breakdown, (os.breakdown->>'supplier_id')::uuid, o.edition, o.edition_max, o.signed and pr.signable, o.numbered and pr.signable,
    jsonb_build_object('name', k.legal_name, 'phone', k.phone, 'cep', k.cep, 'street', k.street, 'number', k.number, 'complement', k.complement,
      'district', k.district, 'city', k.city, 'uf', k.uf),
    c, public._print_orientation(mw, mh), mp, api)
  returning ref into v_ref;
  return v_ref;
end $$;
revoke execute on function public.buy_print(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.buy_print(uuid, uuid, uuid, text) to authenticated;

-- opções à venda: com o recorte (só a posição, para a prévia do comprador)
drop function if exists public.work_print_options(uuid);
create function public.work_print_options(p_work uuid)
returns table(offer_id uuid, edition text, edition_max int, remaining int, signed boolean, numbered boolean,
              product_id uuid, product_name text, paper text, finish text, size_id uuid, label text, w_cm numeric, h_cm numeric, price_cents int,
              kind text, frame text, colors text[], sort int, crop jsonb)
language sql stable security definer set search_path='' as $$
  select o.id, o.edition, o.edition_max, case when o.edition = 'limited' then o.edition_max - o.sold_count - public._print_held(o.id) end,
         o.signed and p.signable, o.numbered and p.signable,
         p.id, p.name, p.paper, p.finish, z.id, z.label, z.w_cm, z.h_cm, os.price_cents, p.kind, p.frame, p.colors, p.sort,
         case when not public._print_aspect_ok(p.id, z.id, o.master_w, o.master_h) then (wk.print_crops -> public._print_ratio_key(z.w_cm, z.h_cm)) - 'path' end
  from public.print_offers o
  join public.works wk on wk.id = o.work_id and wk.status <> 'review' and wk.hidden_at is null
  join public.print_offer_sizes os on os.offer_id = o.id and os.price_cents is not null
  join public.print_products p on p.id = os.product_id
  join public.print_sizes z on z.id = os.size_id
  where o.work_id = p_work and o.status = 'active' and public.is_member()
    and (o.edition = 'open' or o.sold_count + public._print_held(o.id) < o.edition_max)
  order by p.sort, p.name, z.w_cm * z.h_cm
$$;
revoke execute on function public.work_print_options(uuid) from public, anon;
grant execute on function public.work_print_options(uuid) to authenticated;

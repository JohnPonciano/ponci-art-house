-- Shopee com preço próprio: a taxa da Shopee em 2026 é por faixa de preço (20% + R$ 4,50 até R$ 79,99; 14% + R$ 16/20/26 acima),
-- e no mesmo preço do site a PONCI ficaria com 0 a 12% (algumas variações no prejuízo). Agora cada variação na Shopee tem o
-- menor preço (terminado em ,90) que deixa pelo menos 15% livres para a PONCI, depois de custo, artista, imposto, taxa da
-- Shopee e reserva de reimpressão. Nunca abaixo do preço do site. A artista recebe igual nos dois canais.

alter table public.shopee_settings add column if not exists fee_tiers jsonb not null default
  '[{"upto":8000,"pct":20,"fixed":450},{"upto":10000,"pct":14,"fixed":1600},{"upto":20000,"pct":14,"fixed":2000},{"upto":null,"pct":14,"fixed":2600}]';
alter table public.shopee_settings add column if not exists min_margin_pct numeric(5,2) not null default 15 check (min_margin_pct between 0 and 50);
alter table public.shopee_settings add column if not exists reserve_pct numeric(5,2) not null default 5 check (reserve_pct between 0 and 20);

-- taxa da Shopee para um preço (primeira faixa cujo teto passa do preço)
create or replace function public._shopee_fee(p_price int, p_tiers jsonb) returns int
language sql immutable set search_path='' as $$
  select coalesce((select round(p_price * (t->>'pct')::numeric / 100) + (t->>'fixed')::int
                   from jsonb_array_elements(p_tiers) with ordinality x(t, i)
                   where t->>'upto' is null or p_price < (t->>'upto')::int order by i limit 1), 0)::int
$$;

-- o que sobra livre para a PONCI num preço da Shopee
create or replace function public._shopee_net(p_price int, p_cost int, p_artist int, p_tax numeric, p_reserve numeric, p_tiers jsonb) returns int
language sql immutable set search_path='' as $$
  select (p_price - p_cost - p_artist - round(p_price * p_tax / 100) - round(p_price * p_reserve / 100) - public._shopee_fee(p_price, p_tiers))::int
$$;

-- menor preço (o do site, ou o próximo terminado em ,90) com a margem mínima
create or replace function public._shopee_price(p_site int, p_cost int, p_artist int, p_tax numeric, p_reserve numeric, p_margin numeric, p_tiers jsonb) returns int
language plpgsql immutable set search_path='' as $$
declare q int := p_site; i int := 0;
begin
  loop
    if public._shopee_net(q, p_cost, p_artist, p_tax, p_reserve, p_tiers) >= ceil(q * p_margin / 100) then return q; end if;
    q := case when q % 100 < 90 then (q / 100) * 100 + 90 else (q / 100) * 100 + 190 end;
    i := i + 1;
    if i > 5000 then raise exception 'Não achei um preço com essa margem.' using errcode='P0001'; end if;
  end loop;
end $$;
revoke execute on function public._shopee_fee(int, jsonb), public._shopee_net(int, int, int, numeric, numeric, jsonb),
  public._shopee_price(int, int, int, numeric, numeric, numeric, jsonb) from public, anon;

drop function if exists public.admin_shopee_settings(numeric, int);
create function public.admin_shopee_settings(p_tiers jsonb, p_min_margin numeric) returns void
language plpgsql security definer set search_path='' as $$
declare t jsonb; prev int := 0; n int := 0;
begin
  perform public._require_admin();
  if jsonb_typeof(p_tiers) <> 'array' or jsonb_array_length(p_tiers) = 0 or jsonb_array_length(p_tiers) > 8 then
    raise exception 'Informe as faixas de taxa.' using errcode='P0001'; end if;
  for t in select * from jsonb_array_elements(p_tiers) loop
    n := n + 1;
    if coalesce((t->>'pct')::numeric, -1) not between 0 and 60 then raise exception 'Comissão entre 0 e 60%%.' using errcode='P0001'; end if;
    if coalesce((t->>'fixed')::int, -1) not between 0 and 10000 then raise exception 'Taxa fixa entre R$ 0 e R$ 100.' using errcode='P0001'; end if;
    if t->>'upto' is null then
      if n <> jsonb_array_length(p_tiers) then raise exception 'Só a última faixa fica sem teto.' using errcode='P0001'; end if;
    elsif (t->>'upto')::int <= prev then raise exception 'As faixas precisam subir de preço.' using errcode='P0001';
    else prev := (t->>'upto')::int; end if;
  end loop;
  if (p_tiers->-1)->>'upto' is not null then raise exception 'A última faixa precisa ficar sem teto.' using errcode='P0001'; end if;
  if p_min_margin is null or p_min_margin < 0 or p_min_margin > 50 then raise exception 'Margem mínima entre 0 e 50%%.' using errcode='P0001'; end if;
  update public.shopee_settings set fee_tiers = p_tiers, min_margin_pct = p_min_margin, updated_at = now() where id = 1;
end $$;
revoke execute on function public.admin_shopee_settings(jsonb, numeric) from public, anon;
grant execute on function public.admin_shopee_settings(jsonb, numeric) to authenticated;

create or replace function public.shopee_listing_preview(p_work uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare wk record; st public.shopee_settings; o public.print_offers; models jsonb; title text; descr text;
begin
  perform public._require_admin();
  select w.*, p.display_name artist into wk from public.works w join public.profiles p on p.id = w.artist_id where w.id = p_work;
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  select * into st from public.shopee_settings where id = 1;
  select * into o from public.print_offers where work_id = p_work and status = 'active';
  select coalesce(jsonb_agg(m || jsonb_build_object(
      'shopee_fee_cents', public._shopee_fee((m->>'price_cents')::int, st.fee_tiers),
      'ponci_cents', public._shopee_net((m->>'price_cents')::int, (m->>'cost')::int, (m->>'artist_cents')::int, (m->>'tax_pct')::numeric, st.reserve_pct, st.fee_tiers),
      'margin_pct', round(public._shopee_net((m->>'price_cents')::int, (m->>'cost')::int, (m->>'artist_cents')::int, (m->>'tax_pct')::numeric, st.reserve_pct, st.fee_tiers)
                          * 100.0 / (m->>'price_cents')::int, 1))
    order by (m->>'area')::numeric, m->>'finish'), '[]') into models from (
    select jsonb_build_object(
      'size', z.label, 'area', z.w_cm * z.h_cm, 'w', z.w_cm, 'h', z.h_cm,
      'finish', case when c.color is null then pr.name else pr.name || ' · ' || lower(c.color) end,
      'sku', left(upper(substr(wk.slug, 1, 16)) || '-' || replace(z.label, ' ', '') || '-' || left(pr.id::text, 4) || coalesce('-' || left(upper(c.color), 2), ''), 50),
      'site_price_cents', os.price_cents,
      'price_cents', public._shopee_price(os.price_cents, coalesce((os.breakdown->>'fixed')::int, 0), os.artist_fee_cents,
                       coalesce((os.breakdown->>'tax_pct')::numeric, 6), st.reserve_pct, st.min_margin_pct, st.fee_tiers),
      'cost', coalesce((os.breakdown->>'fixed')::int, 0), 'tax_pct', coalesce((os.breakdown->>'tax_pct')::numeric, 6),
      'artist_cents', os.artist_fee_cents,
      'weight_kg', round(0.35 + z.w_cm * z.h_cm / 10000 * case when pr.name ilike '%vidro%' then 9 when pr.name ilike '%moldura%' then 5 else 1 end, 2),
      'printile', exists(select 1 from public.printile_variants v where v.product_id = pr.id and v.size_id = z.id
                          and v.orientation = public._print_orientation(o.master_w, o.master_h) and v.color = coalesce(c.color, ''))) m
    from public.print_offer_sizes os
    join public.print_products pr on pr.id = os.product_id and pr.kind = 'quadro'
    join public.print_sizes z on z.id = os.size_id
    left join lateral unnest(case when coalesce(array_length(pr.colors, 1), 0) > 0 then pr.colors else array[null::text] end) c(color) on true
    where os.offer_id = o.id and os.price_cents is not null) x;
  title := left(wk.title || ' · Quadro de ' || wk.artist || ' · Arte brasileira', 120);
  descr := wk.title || ', de ' || wk.artist || E'.\n\n'
    || coalesce(nullif(btrim(array_to_string(wk.description, E'\n\n')), '') || E'\n\n', '')
    || E'Reprodução autorizada pela artista, impressa sob encomenda e enviada pronta para pendurar.\n'
    || E'Escolha o tamanho e o acabamento: pôster, quadro com moldura ou com moldura e vidro.\n\n'
    || E'Uma curadoria PONCI: arte de artistas brasileiros independentes.';
  return jsonb_build_object(
    'work', jsonb_build_object('id', wk.id, 'title', wk.title, 'artist', wk.artist, 'slug', wk.slug, 'image', wk.image_path, 'hidden', wk.hidden_at is not null),
    'ready', o.id is not null and jsonb_array_length(models) > 0,
    'reason', case when o.id is null then 'Esta obra não tem prints à venda agora.' when jsonb_array_length(models) = 0 then 'Esta obra não tem quadros à venda (só fine art).' end,
    'title', title, 'description', descr, 'models', models,
    'fee_tiers', st.fee_tiers, 'min_margin_pct', st.min_margin_pct, 'reserve_pct', st.reserve_pct,
    'min_ponci_cents', (select min((m->>'ponci_cents')::int) from jsonb_array_elements(models) m),
    'min_margin', (select min((m->>'margin_pct')::numeric) from jsonb_array_elements(models) m));
end $$;

create or replace function public.admin_shopee_set(p_work uuid, p_on boolean, p_note text default '') returns text
language plpgsql security definer set search_path='' as $$
declare pv jsonb; cur public.shopee_listings;
begin
  perform public._require_admin();
  select * into cur from public.shopee_listings where work_id = p_work;
  if coalesce(p_on, false) then
    pv := public.shopee_listing_preview(p_work);
    if not (pv->>'ready')::boolean then raise exception '%', pv->>'reason' using errcode='P0001'; end if;
    if (pv->'work'->>'hidden')::boolean then raise exception 'A obra está oculta na galeria.' using errcode='P0001'; end if;
    if (pv->>'min_margin')::numeric < (pv->>'min_margin_pct')::numeric then
      raise exception 'Algum tamanho fica abaixo da margem mínima. Revise as taxas.' using errcode='P0001'; end if;
    insert into public.shopee_listings(work_id, status, enabled_by, note, models)
    values (p_work, 'queued', auth.uid(), left(coalesce(p_note, ''), 300), pv->'models')
    on conflict (work_id) do update set status = 'queued', models = pv->'models',
      enabled_by = auth.uid(), enabled_at = now(), note = left(coalesce(nullif(p_note, ''), public.shopee_listings.note), 300), error = null, updated_at = now();
    return 'queued';
  else
    if cur.work_id is null then return 'off'; end if;
    update public.shopee_listings set status = case when item_id is null then 'removed' else 'paused' end, updated_at = now() where work_id = p_work;
    return 'off';
  end if;
end $$;

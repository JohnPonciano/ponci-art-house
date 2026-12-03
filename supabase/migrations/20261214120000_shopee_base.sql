-- Shopee (só quadros da Printile): o admin escolhe no CRM quais obras vão, com o mesmo preço do site.
-- A taxa da Shopee sai da comissão da PONCI (e do que seria a taxa do Mercado Pago, que lá não existe); a artista recebe igual.
-- Esta parte não fala com a Shopee ainda: guarda a escolha, as taxas e monta a prévia do anúncio (variações, preço e margem).

create table if not exists public.shopee_settings (
  id int primary key default 1 check (id = 1),
  fee_pct numeric(5,2) not null default 20 check (fee_pct between 0 and 60),   -- comissão + taxa de transação da Shopee
  fee_fixed_cents int not null default 400 check (fee_fixed_cents between 0 and 5000), -- taxa fixa por item vendido
  partner_id bigint, shop_id bigint, shop_name text,
  connected_at timestamptz, last_sync_at timestamptz, last_error text,
  updated_at timestamptz not null default now()
);
insert into public.shopee_settings(id) values (1) on conflict do nothing;
alter table public.shopee_settings enable row level security;
drop policy if exists "shopee: admin lê" on public.shopee_settings;
create policy "shopee: admin lê" on public.shopee_settings for select to authenticated using ((select public.is_admin()));

create table if not exists public.shopee_listings (
  work_id uuid primary key references public.works on delete cascade,
  status text not null default 'queued' check (status in ('queued','live','paused','error','removed')),
  enabled_by uuid, enabled_at timestamptz not null default now(),
  note text not null default '' check (length(note) <= 300),     -- ex.: "combinado com a artista por WhatsApp em 03/12"
  item_id bigint, models jsonb, last_sync_at timestamptz, error text,
  updated_at timestamptz not null default now()
);
alter table public.shopee_listings enable row level security;
drop policy if exists "shopee: admin lê anúncios" on public.shopee_listings;
create policy "shopee: admin lê anúncios" on public.shopee_listings for select to authenticated using ((select public.is_admin()));

-- pedido de print também pode vir da Shopee
alter table public.print_orders add column if not exists channel text not null default 'site' check (channel in ('site','shopee'));
alter table public.print_orders add column if not exists ext_order_ref text;

create or replace function public.admin_shopee_settings(p_fee_pct numeric, p_fee_fixed_cents int) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public._require_admin();
  if p_fee_pct is null or p_fee_pct < 0 or p_fee_pct > 60 then raise exception 'Taxa percentual entre 0 e 60%%.' using errcode='P0001'; end if;
  if p_fee_fixed_cents is null or p_fee_fixed_cents < 0 or p_fee_fixed_cents > 5000 then raise exception 'Taxa fixa entre R$ 0 e R$ 50.' using errcode='P0001'; end if;
  update public.shopee_settings set fee_pct = p_fee_pct, fee_fixed_cents = p_fee_fixed_cents, updated_at = now() where id = 1;
end $$;

-- prévia do anúncio: título, descrição, fotos, variações (tamanho × acabamento/cor) com preço do site e margem da PONCI
create or replace function public.shopee_listing_preview(p_work uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare wk record; st public.shopee_settings; o public.print_offers; models jsonb; title text; descr text;
begin
  perform public._require_admin();
  select w.*, p.display_name artist into wk from public.works w join public.profiles p on p.id = w.artist_id where w.id = p_work;
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  select * into st from public.shopee_settings where id = 1;
  select * into o from public.print_offers where work_id = p_work and status = 'active';
  select coalesce(jsonb_agg(m order by (m->>'area')::numeric, m->>'finish'), '[]') into models from (
    select jsonb_build_object(
      'size', z.label, 'area', z.w_cm * z.h_cm, 'w', z.w_cm, 'h', z.h_cm,
      'finish', case when c.color is null then pr.name else pr.name || ' · ' || lower(c.color) end,
      'sku', left(upper(substr(wk.slug, 1, 16)) || '-' || replace(z.label, ' ', '') || '-' || left(pr.id::text, 4) || coalesce('-' || left(upper(c.color), 2), ''), 50),
      'price_cents', os.price_cents,
      'shopee_fee_cents', round(os.price_cents * st.fee_pct / 100) + st.fee_fixed_cents,
      'ponci_cents', coalesce((os.breakdown->>'commission')::int, 0) + coalesce((os.breakdown->>'payment_fee')::int, 0)
                     - (round(os.price_cents * st.fee_pct / 100) + st.fee_fixed_cents)::int,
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
    'fee_pct', st.fee_pct, 'fee_fixed_cents', st.fee_fixed_cents,
    'min_ponci_cents', (select min((m->>'ponci_cents')::int) from jsonb_array_elements(models) m));
end $$;

-- ligar / desligar uma obra na Shopee (o envio de verdade entra quando a loja estiver conectada)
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
    if (pv->>'min_ponci_cents')::int < 0 then raise exception 'Com a taxa da Shopee, algum tamanho dá prejuízo para a PONCI. Revise as taxas.' using errcode='P0001'; end if;
    insert into public.shopee_listings(work_id, status, enabled_by, note)
    values (p_work, 'queued', auth.uid(), left(coalesce(p_note, ''), 300))
    on conflict (work_id) do update set status = 'queued',
      enabled_by = auth.uid(), enabled_at = now(), note = left(coalesce(nullif(p_note, ''), public.shopee_listings.note), 300), error = null, updated_at = now();
    return 'queued';
  else
    if cur.work_id is null then return 'off'; end if;
    update public.shopee_listings set status = case when item_id is null then 'removed' else 'paused' end, updated_at = now() where work_id = p_work;
    return 'off';
  end if;
end $$;

-- obra oculta, removida ou sem prints: o anúncio pausa sozinho
create or replace function public._shopee_follow_work() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (new.hidden_at is not null or new.archived_at is not null) then
    update public.shopee_listings set status = case when item_id is null then 'removed' else 'paused' end,
      error = 'Obra saiu da galeria.', updated_at = now() where work_id = new.id and status in ('queued','live');
  end if;
  return new;
end $$;
drop trigger if exists shopee_follow_work on public.works;
create trigger shopee_follow_work after update of hidden_at, archived_at on public.works for each row execute function public._shopee_follow_work();

create or replace function public._shopee_follow_offer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status <> 'active' then
    update public.shopee_listings set status = case when item_id is null then 'removed' else 'paused' end,
      error = 'Os prints da obra saíram de venda.', updated_at = now() where work_id = new.work_id and status in ('queued','live');
  end if;
  return new;
end $$;
drop trigger if exists shopee_follow_offer on public.print_offers;
create trigger shopee_follow_offer after update of status on public.print_offers for each row execute function public._shopee_follow_offer();

revoke execute on function public._shopee_follow_work(), public._shopee_follow_offer() from public, anon, authenticated;
revoke execute on function public.admin_shopee_settings(numeric, int), public.shopee_listing_preview(uuid), public.admin_shopee_set(uuid, boolean, text) from public, anon;
grant execute on function public.admin_shopee_settings(numeric, int), public.shopee_listing_preview(uuid), public.admin_shopee_set(uuid, boolean, text) to authenticated;

-- Obra oculta ou removida pela artista some de todo lugar: vitrine pública, contagem da rede e sacola (não dá mais para pagar).
create or replace function public.vitrine(p_limit int default 6)
returns table(id uuid, slug text, no int, title text, year int, cat text, medium text, h int, w int, edition text,
              gen jsonb, image_path text, img_w int, img_h int, artist_name text, reproduction boolean)
language sql stable security definer set search_path='' as $$
  select w.id, w.slug, w.no, w.title, w.year, w.cat, w.medium, w.h, w.w, w.edition, w.gen, w.image_path, w.img_w, w.img_h, p.display_name, w.reproduction
  from public.works w join public.profiles p on p.id = w.artist_id
  where w.status = 'published' and w.hidden_at is null and w.archived_at is null
  order by w.created_at desc limit least(greatest(p_limit,1),24)
$$;

create or replace function public.network_stats() returns json
language sql stable security definer set search_path='' as $$
  select json_build_object(
    'artists', (select count(*) from public.profiles where role='artist' and member_code <> 'PONCI'),
    'buyers', (select count(*) from public.profiles where role='buyer' and member_code <> 'PONCI'),
    'published', (select count(*) from public.works where status='published' and hidden_at is null and archived_at is null))
$$;

create or replace function public.cart_view()
returns table(id uuid, kind text, work_id uuid, slug text, title text, artist_name text, image_path text, img_w int, img_h int,
              label text, price_cents bigint, available boolean, note text)
language sql stable security definer set search_path='' as $$
  select c.id, c.kind, w.id, w.slug, w.title, ap.display_name, w.image_path, w.img_w, w.img_h,
    case when c.kind = 'original' then 'Obra original · ' || w.h || ' × ' || w.w || ' cm'
         when p.kind = 'quadro' then p.name || ' · ' || z.label || ' cm' || coalesce(' · moldura ' || lower(c.frame_color), '')
         else 'Print · ' || z.label || ' · ' || p.name end,
    case when c.kind = 'original' then w.price::bigint * 100 else os.price_cents::bigint end,
    case when w.hidden_at is not null or w.archived_at is not null then false
         when c.kind = 'original' then w.status = 'published'
         else o.status = 'active' and os.price_cents is not null and (o.edition = 'open' or o.sold_count + public._print_held(o.id) < o.edition_max) end,
    case when w.hidden_at is not null or w.archived_at is not null then 'A artista tirou esta obra da galeria.'
         when c.kind = 'original' and w.status <> 'published' then 'Alguém comprou antes.'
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

-- e quem já tinha na sacola perde o item na próxima vez que abrir (cart_view marca indisponível)

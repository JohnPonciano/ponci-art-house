-- Página pública da obra (/obra/[slug]): leitura sem login, para buscadores e assistentes de IA
-- poderem mostrar a obra e apontar onde ela está à venda. Só obra publicada, visível e de artista real
-- (contas demo ficam de fora). Sem preço, sem foto grande (a página usa a miniatura) e sem dados do comprador.

create or replace function public.public_work(p_slug text)
returns table(id uuid, slug text, no int, title text, year int, cat text, medium text, h int, w int, edition text,
              description text[], gen jsonb, image_path text, img_w int, img_h int, reproduction boolean,
              original_for_sale boolean, has_prints boolean, created_at timestamptz,
              artist_name text, artist_city text, artist_practice text)
language sql stable security definer set search_path='' as $$
  select w.id, w.slug, w.no, w.title, w.year, w.cat, w.medium, w.h, w.w, w.edition,
    w.description, w.gen, w.image_path, w.img_w, w.img_h, w.reproduction,
    w.original_for_sale,
    exists(select 1 from public.print_offers o where o.work_id = w.id and o.status = 'active'),
    w.created_at, p.display_name, p.city, p.practice
  from public.works w join public.profiles p on p.id = w.artist_id
  where w.slug = p_slug and w.status = 'published' and w.hidden_at is null and w.archived_at is null
    and not public._is_demo(w.artist_id)
$$;

-- Índice para o sitemap: slugs das obras públicas, mais recentes primeiro.
create or replace function public.public_works_index(p_limit int default 5000)
returns table(slug text, created_at timestamptz)
language sql stable security definer set search_path='' as $$
  select w.slug, w.created_at
  from public.works w
  where w.status = 'published' and w.hidden_at is null and w.archived_at is null
    and not public._is_demo(w.artist_id)
  order by w.created_at desc limit least(greatest(p_limit,1),5000)
$$;

grant execute on function public.public_work(text) to anon, authenticated;
grant execute on function public.public_works_index(int) to anon, authenticated;

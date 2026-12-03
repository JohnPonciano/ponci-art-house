-- Quadros sem dor de cabeça: o formato da obra decide quais quadros aparecem.
--   quase quadrada (lado menor ≥ 90% do maior) -> só quadrados; retangular -> só retangulares (na orientação da obra),
--   nos formatos parecidos (até 15% de diferença; se nenhum, o mais próximo). Formato quase igual: recorte automático
--   pelo centro, feito no navegador da artista; ela ajusta se quiser.
-- E o acabamento (pôster, moldura, moldura com vidro) é escolha do comprador: a artista libera o tamanho e todos entram.

create or replace function public._print_family_ok(p_w int, p_h int, p_wcm numeric, p_hcm numeric) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare r numeric; k numeric; best numeric;
begin
  if coalesce(p_w, 0) <= 0 or coalesce(p_h, 0) <= 0 then return false; end if;
  r := least(p_w, p_h)::numeric / greatest(p_w, p_h);
  k := round(least(p_wcm, p_hcm) / greatest(p_wcm, p_hcm), 3);
  if r >= 0.9 then return k = 1; end if;
  if k = 1 then return false; end if;
  if abs(r - k) / k <= 0.15 then return true; end if;
  select x into best from (select distinct round(least(z.w_cm, z.h_cm) / greatest(z.w_cm, z.h_cm), 3) x from public.print_sizes z where z.active) s
  where x < 1 order by abs(r - x) limit 1;
  return k = best;
end $$;
revoke execute on function public._print_family_ok(int, int, numeric, numeric) from public, anon, authenticated;

-- publicação automática: fine art no primeiro papel; quadros em todos os acabamentos, nos tamanhos do formato da obra
-- (com o recorte automático quando o formato não é idêntico)
create or replace function public._auto_publish_prints(p_work uuid, p_note text) returns int
language plpgsql security definer set search_path='' as $$
declare wk public.works; v uuid; p record; z record; px numeric; n int := 0; t jsonb; b text; h text; a uuid; zz jsonb; cr jsonb; fw int; fh int;
begin
  select * into wk from public.works where id = p_work;
  if wk.id is null or wk.print_master_path is null or wk.reproduction or wk.status = 'review' then return 0; end if;
  if exists(select 1 from public.print_offers where work_id = wk.id) then return 0; end if;
  begin
    insert into public.print_offers(work_id, artist_id, edition, signed, numbered, master_path, master_w, master_h)
    values (wk.id, wk.artist_id, 'open', false, false, wk.print_master_path, wk.print_master_w, wk.print_master_h) returning id into v;
    for p in (select * from public.print_products where active and kind = 'fineart' order by sort, name limit 1)
             union all (select * from public.print_products where active and kind = 'quadro' order by sort, name) loop
      for z in select * from public.print_sizes where active order by w_cm * h_cm loop
        continue when (public._print_best_cost(p.id, z.id)).id is null;
        fw := wk.print_master_w; fh := wk.print_master_h;
        if p.aspect_strict then
          continue when not public._print_family_ok(wk.print_master_w, wk.print_master_h, z.w_cm, z.h_cm);
          if not public._print_aspect_ok(p.id, z.id, wk.print_master_w, wk.print_master_h) then
            cr := wk.print_crops -> public._print_ratio_key(z.w_cm, z.h_cm);
            continue when cr is null;
            fw := (cr->>'w')::int; fh := (cr->>'h')::int;
          end if;
        end if;
        px := p.min_dpi / 2.54;
        continue when greatest(fw, fh) < ceil(greatest(z.w_cm, z.h_cm) * px) or least(fw, fh) < ceil(least(z.w_cm, z.h_cm) * px);
        continue when p.kind = 'quadro' and lower(wk.print_master_path) ~ '\.tiff?$';
        insert into public.print_offer_sizes(offer_id, product_id, size_id, artist_fee_cents) values (v, p.id, z.id, public._print_fee_suggest(z.label, z.w_cm, z.h_cm));
        n := n + 1;
      end loop;
    end loop;
    if n = 0 then raise exception 'sem tamanhos'; end if;
    t := public._print_terms(v);
    b := public._print_auth_body(t, wk.artist_id) || E'\n' || p_note || E'\n';
    h := encode(extensions.digest(b, 'sha256'), 'hex');
    insert into public.print_authorizations(offer_id, work_id, artist_id, terms, body, sha256)
    values (v, wk.id, wk.artist_id, t || jsonb_build_object('consent', p_note), b, h) returning id into a;
    for zz in select * from jsonb_array_elements(t->'sizes') loop
      update public.print_offer_sizes set cost_id = (zz->'quote'->>'cost_id')::uuid, settings_id = (zz->'quote'->>'settings_id')::bigint,
        breakdown = zz->'quote', price_cents = (zz->>'price')::int
      where offer_id = v and product_id = (zz->>'product')::uuid and size_id = (zz->>'size')::uuid;
    end loop;
    update public.print_offers set status = 'active', authorization_id = a, published_at = now(), updated_at = now() where id = v;
    return n;
  exception when others then
    return 0;
  end;
end $$;
revoke execute on function public._auto_publish_prints(uuid, text) from public, anon, authenticated;

-- recorte: só tira os prints da vitrine quando a oferta à venda usa esse formato (recorte novo de formato fora da oferta não mexe)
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
      'x', round((p_crop->>'x')::numeric, 4), 'y', round((p_crop->>'y')::numeric, 4), 'cw', round((p_crop->>'cw')::numeric, 4), 'ch', round((p_crop->>'ch')::numeric, 4),
      'auto', coalesce((p_crop->>'auto')::boolean, false)))
    where id = wk.id;
  end if;
  update public.print_offers o set status = 'draft', authorization_id = null, updated_at = now()
  where o.work_id = wk.id and o.status = 'active'
    and exists(select 1 from public.print_offer_sizes os join public.print_products p on p.id = os.product_id and p.aspect_strict
               join public.print_sizes z on z.id = os.size_id
               where os.offer_id = o.id and public._print_ratio_key(z.w_cm, z.h_cm) = k
                 and not public._print_aspect_ok(p.id, z.id, o.master_w, o.master_h));
end $$;
revoke execute on function public.set_print_crop(uuid, text, jsonb) from public, anon;
grant execute on function public.set_print_crop(uuid, text, jsonb) to authenticated;

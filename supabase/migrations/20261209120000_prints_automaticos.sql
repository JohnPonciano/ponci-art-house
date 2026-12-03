-- Prints sem passo extra: a artista autoriza no cadastro (ou com um clique depois) e os prints entram à venda sozinhos,
-- nos tamanhos que o arquivo permite, com os valores sugeridos pela PONCI. Fica registrada uma autorização normal
-- (texto + SHA-256), com a nota de como e quando a artista deu o aceite. Ela pode mudar valores ou pausar depois.

alter table public.works add column if not exists prints_consent_at timestamptz;

-- remuneração sugerida por tamanho (a mesma da tela da artista)
create or replace function public._print_fee_suggest(p_label text, p_w numeric, p_h numeric) returns int language sql immutable set search_path='' as $$
  select case p_label when 'A4' then 4000 when 'A3' then 6000 when 'A2' then 10000 when '50 × 70' then 14000
    when '15 × 20' then 2000 when '20 × 30' then 3000 when '30 × 30' then 3500 when '30 × 40' then 4000 when '40 × 40' then 5000
    when '40 × 60' then 6000 when '60 × 60' then 8000 when '60 × 90' then 10000
    else (round(4000 * power(p_w * p_h / 623.7, 0.6) / 500) * 500)::int end
$$;

-- monta e publica a oferta com o sugerido; devolve quantos tamanhos entraram (0 = não deu, fica para a artista configurar)
create or replace function public._auto_publish_prints(p_work uuid, p_note text) returns int
language plpgsql security definer set search_path='' as $$
declare wk public.works; v uuid; p record; z record; px numeric; n int := 0; t jsonb; b text; h text; a uuid; zz jsonb;
begin
  select * into wk from public.works where id = p_work;
  if wk.id is null or wk.print_master_path is null or wk.reproduction or wk.status = 'review' then return 0; end if;
  if exists(select 1 from public.print_offers where work_id = wk.id) then return 0; end if;
  begin
    insert into public.print_offers(work_id, artist_id, edition, signed, numbered, master_path, master_w, master_h)
    values (wk.id, wk.artist_id, 'open', false, false, wk.print_master_path, wk.print_master_w, wk.print_master_h) returning id into v;
    for p in (select * from public.print_products where active and kind = 'fineart' order by sort, name limit 1)
             union all (select * from public.print_products where active and kind = 'quadro' order by sort, name limit 2) loop
      for z in select * from public.print_sizes where active order by w_cm * h_cm loop
        continue when (public._print_best_cost(p.id, z.id)).id is null;
        continue when p.aspect_strict and not public._print_aspect_ok(p.id, z.id, wk.print_master_w, wk.print_master_h);
        px := p.min_dpi / 2.54;
        continue when greatest(wk.print_master_w, wk.print_master_h) < ceil(greatest(z.w_cm, z.h_cm) * px)
                   or least(wk.print_master_w, wk.print_master_h) < ceil(least(z.w_cm, z.h_cm) * px);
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
    return 0;   -- nada fica pela metade: a artista configura na seção de prints
  end;
end $$;
revoke execute on function public._print_fee_suggest(text, numeric, numeric), public._auto_publish_prints(uuid, text) from public, anon, authenticated;

-- aprovada na curadoria com aceite no cadastro: prints à venda na hora
create or replace function public._works_auto_prints() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.status = 'review' and new.status <> 'review' and new.prints_wanted and new.prints_consent_at is not null then
    perform public._auto_publish_prints(new.id, format('Aceite dado pela artista no cadastro da obra em %s, com os valores sugeridos pela PONCI.', to_char(new.prints_consent_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')));
  end if;
  return new;
end $$;
revoke execute on function public._works_auto_prints() from public, anon, authenticated;
drop trigger if exists works_auto_prints on public.works;
create trigger works_auto_prints after update of status on public.works for each row execute function public._works_auto_prints();

-- obra já publicada: a artista põe os prints à venda com um clique
create or replace function public.publish_suggested_prints(p_work uuid) returns int
language plpgsql security definer set search_path='' as $$
declare wk public.works; n int;
begin
  select * into wk from public.works where id = p_work and artist_id = auth.uid();
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  if not public.is_member() then raise exception 'Conta inativa.' using errcode='P0001'; end if;
  if wk.status = 'review' then raise exception 'A obra precisa ser aprovada pela curadoria antes.' using errcode='P0001'; end if;
  if exists(select 1 from public.print_offers where work_id = wk.id) then raise exception 'Esta obra já tem prints configurados: ajuste e autorize abaixo.' using errcode='P0001'; end if;
  if wk.print_master_path is null then raise exception 'Envie o arquivo em alta resolução primeiro.' using errcode='P0001'; end if;
  update public.works set prints_wanted = true, prints_consent_at = coalesce(prints_consent_at, now()) where id = wk.id;
  n := public._auto_publish_prints(wk.id, format('Aceite dado pela artista em %s, com um clique, com os valores sugeridos pela PONCI.', to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')));
  if n = 0 then raise exception 'Não deu para montar os prints automaticamente (arquivo pequeno ou formato diferente). Configure os tamanhos abaixo.' using errcode='P0001'; end if;
  return n;
end $$;
revoke execute on function public.publish_suggested_prints(uuid) from public, anon;
grant execute on function public.publish_suggested_prints(uuid) to authenticated;

-- 1) Contas de teste do admin: um artista e um colecionador (@demo.ponci.art) para testar fluxos de verdade.
--    O admin troca de conta com um clique; a senha é aleatória, fica no cofre e só o servidor usa.
--    Isolamento: obras de contas de teste só aparecem para contas de teste e para o admin; pedidos de quadro feitos
--    por conta de teste não vão para a Printile (o envio é simulado e o admin avança as etapas).
-- 2) Fine art acompanhado de perto: etapas na gráfica (enviado, imprimindo, pronto) com data, para avisar o comprador.

-- ---------- 1) contas de teste ----------
create or replace function public._cpf_gen() returns text language plpgsql volatile set search_path='' as $$
declare b text; s int; d1 int; d2 int; i int;
begin
  loop
    b := lpad((floor(random() * 999999998) + 1)::bigint::text, 9, '0');
    s := 0; for i in 1..9 loop s := s + substr(b, i, 1)::int * (11 - i); end loop;
    d1 := (s * 10) % 11; if d1 = 10 then d1 := 0; end if;
    s := 0; for i in 1..9 loop s := s + substr(b, i, 1)::int * (12 - i); end loop; s := s + d1 * 2;
    d2 := (s * 10) % 11; if d2 = 10 then d2 := 0; end if;
    b := b || d1 || d2;
    exit when public._cpf_valid(b) and not exists(select 1 from public.kyc where doc_number = b);
  end loop;
  return b;
end $$;
revoke execute on function public._cpf_gen() from public, anon, authenticated;

-- dados para entrar (ou criar) a conta de teste do papel pedido; a senha nasce aleatória no cofre
create or replace function public.admin_test_credentials(p_role text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.member_role; em text; pw text; sid uuid; uid uuid; inv text;
begin
  perform public._require_admin();
  if p_role not in ('artist','buyer') then raise exception 'Papel inválido.' using errcode='P0001'; end if;
  r := p_role::public.member_role;
  em := case r when 'artist' then 'teste.artista@demo.ponci.art' else 'teste.colecionador@demo.ponci.art' end;
  select decrypted_secret into pw from vault.decrypted_secrets where name = 'test_pw_' || p_role;
  if pw is null then
    pw := 'Tst-' || encode(extensions.gen_random_bytes(18), 'hex');
    perform vault.create_secret(pw, 'test_pw_' || p_role, 'Senha da conta de teste do admin');
  end if;
  select id into uid from auth.users where email = em;
  if uid is not null then
    -- garante que a senha do cofre é a da conta (ex.: alguém trocou pelo site)
    update auth.users set encrypted_password = extensions.crypt(pw, extensions.gen_salt('bf', 10)), email_confirmed_at = coalesce(email_confirmed_at, now())
    where id = uid and encrypted_password <> extensions.crypt(pw, encrypted_password);
    return jsonb_build_object('email', em, 'password', pw, 'exists', true);
  end if;
  inv := case r when 'artist' then 'PONCI-TESTE-ARTISTA' else 'PONCI-TESTE-COLECAO' end;
  insert into public.invites(code, role, uses_left, auto_approve, note) values (inv, r, 1, true, 'Conta de teste do admin')
  on conflict (code) do update set uses_left = greatest(public.invites.uses_left, 1), auto_approve = true;
  return jsonb_build_object('email', em, 'password', pw, 'exists', false, 'invite', inv, 'cpf', public._cpf_gen(), 'phone', '5511900000000',
    'name', case r when 'artist' then 'Artista Teste' else 'Colecionador Teste' end,
    'docs', (select coalesce(jsonb_agg(d.id), '[]') from public.current_documents() d where d.slug = any(public.required_slugs(r))));
end $$;

-- depois de criada: e-mail confirmado, conta ativa e cadastro completo (endereço fictício de teste)
create or replace function public.admin_test_finalize(p_role text) returns uuid
language plpgsql security definer set search_path='' as $$
declare em text; uid uuid;
begin
  perform public._require_admin();
  em := case p_role when 'artist' then 'teste.artista@demo.ponci.art' when 'buyer' then 'teste.colecionador@demo.ponci.art' end;
  if em is null then raise exception 'Papel inválido.' using errcode='P0001'; end if;
  select id into uid from auth.users where email = em;
  if uid is null then raise exception 'Conta de teste ainda não foi criada.' using errcode='P0001'; end if;
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = uid;
  update public.profiles set status = 'active', display_name = case when role = 'artist' then 'Artista Teste' else display_name end where id = uid;
  update public.kyc set birth_date = coalesce(birth_date, date '1990-01-01'), cep = coalesce(nullif(cep, ''), '01310100'), street = coalesce(nullif(street, ''), 'Avenida Paulista'),
    number = coalesce(nullif(number, ''), '1000'), district = coalesce(nullif(district, ''), 'Bela Vista'), city = coalesce(nullif(city, ''), 'São Paulo'), uf = coalesce(nullif(uf, ''), 'SP'),
    pep = coalesce(pep, false), completed_at = coalesce(completed_at, now()), updated_at = now()
  where user_id = uid;
  return uid;
end $$;
revoke execute on function public.admin_test_credentials(text), public.admin_test_finalize(text) from public, anon;
grant execute on function public.admin_test_credentials(text), public.admin_test_finalize(text) to authenticated;

-- obras de contas de teste só para contas de teste e para o admin
-- (a regra de leitura roda como quem lê: precisa poder perguntar se uma conta é de teste; só devolve sim/não)
grant execute on function public._is_demo(uuid) to authenticated;
drop policy if exists "obras: vitrine para membros e ateliê para a artista" on public.works;
create policy "obras: vitrine para membros e ateliê para a artista" on public.works for select to authenticated
  using (artist_id = (select auth.uid()) or (status <> 'review' and (select public.is_member())
    and (not public._is_demo(artist_id) or public._is_demo((select auth.uid())))
    and (hidden_at is null
      or exists(select 1 from public.orders o where o.work_id = works.id and o.buyer_id = (select auth.uid()))
      or exists(select 1 from public.print_orders po where po.work_id = works.id and po.buyer_id = (select auth.uid())))));

-- quadro comprado por conta de teste: envio simulado, nada vai para a Printile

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
      'shipping', jsonb_build_object('mode', 'printile'),
      'items', jsonb_build_array(jsonb_build_object('variant_id', v.variant_id, 'quantity', 1, 'external_id', po.ref,
        'art_url', public._print_file_url(po.id, tkn), 'sale_price_cents', po.price_cents)))),
    '{}'::jsonb,
    jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || tok, 'Idempotency-Key', po.ref), 30000);
  update public.print_orders set file_token = tkn, supplier_req_id = req, supplier_error = null, sent_to_supplier_at = now(), updated_at = now() where id = po.id;
end $$;
revoke execute on function public._printile_send(uuid) from public, anon, authenticated;

-- a consulta periódica não pergunta à Printile por pedidos simulados
create or replace function public._printile_check(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare tok text := public._printile_key(); po public.print_orders;
begin
  select * into po from public.print_orders where id = p_order for update;
  if tok is null or po.supplier_order_id is null or po.supplier_order_id like 'TESTE-%' or po.supplier_check_req_id is not null then return; end if;
  update public.print_orders set supplier_check_req_id = net.http_get('https://printile.me/api/public/v1/orders/' || po.supplier_order_id, '{}'::jsonb,
    jsonb_build_object('Authorization', 'Bearer ' || tok), 20000), supplier_checked_at = now() where id = po.id;
end $$;
revoke execute on function public._printile_check(uuid) from public, anon, authenticated;

-- admin avança um pedido simulado (conta de teste): produção → despachado → entregue
create or replace function public.admin_test_advance_print(p_order uuid) returns text
language plpgsql security definer set search_path='' as $$
declare po public.print_orders;
begin
  perform public._require_admin();
  select * into po from public.print_orders where id = p_order for update;
  if po.id is null or po.supplier_order_id is null or po.supplier_order_id not like 'TESTE-%' then raise exception 'Só pedidos de teste simulados.' using errcode='P0001'; end if;
  if po.status = 'in_production' and coalesce(po.supplier_status, '') in ('synced','paid') then
    update public.print_orders set supplier_status = 'in_production', updated_at = now() where id = po.id; return 'in_production';
  elsif po.status = 'in_production' then
    update public.print_orders set status = 'shipped', supplier_status = 'shipped', carrier = 'Correios', tracking_code = 'TESTE' || right(po.ref, 4) || 'BR', shipped_at = now(), updated_at = now() where id = po.id; return 'shipped';
  elsif po.status = 'shipped' then
    update public.print_orders set status = 'delivered', supplier_status = 'delivered', delivered_at = now(), updated_at = now() where id = po.id; return 'delivered';
  end if;
  raise exception 'Pedido já encerrado.' using errcode='P0001';
end $$;
revoke execute on function public.admin_test_advance_print(uuid) from public, anon;
grant execute on function public.admin_test_advance_print(uuid) to authenticated;

-- ---------- 2) fine art: etapas na gráfica ----------
alter table public.print_orders add column if not exists printing_at timestamptz;
alter table public.print_orders add column if not exists ready_at timestamptz;

create or replace function public.admin_fineart_step(p_order uuid, p_step text, p_ref text default null) returns void
language plpgsql security definer set search_path='' as $$
declare po public.print_orders;
begin
  perform public._require_admin();
  select * into po from public.print_orders where id = p_order for update;
  if po.id is null then raise exception 'Pedido não encontrado.' using errcode='P0001'; end if;
  if po.supplier_api is not null then raise exception 'Este pedido é da Printile e anda sozinho.' using errcode='P0001'; end if;
  if po.status <> 'in_production' then raise exception 'Só pedidos pagos e ainda não despachados.' using errcode='P0001'; end if;
  if p_step = 'sent' then
    update public.print_orders set sent_to_supplier_at = coalesce(sent_to_supplier_at, now()), supplier_ref = coalesce(nullif(left(btrim(coalesce(p_ref, '')), 120), ''), supplier_ref), updated_at = now() where id = po.id;
  elsif p_step = 'printing' then
    update public.print_orders set sent_to_supplier_at = coalesce(sent_to_supplier_at, now()), printing_at = coalesce(printing_at, now()), updated_at = now() where id = po.id;
  elsif p_step = 'ready' then
    update public.print_orders set sent_to_supplier_at = coalesce(sent_to_supplier_at, now()), printing_at = coalesce(printing_at, now()), ready_at = coalesce(ready_at, now()), updated_at = now() where id = po.id;
  else raise exception 'Etapa inválida.' using errcode='P0001'; end if;
end $$;
revoke execute on function public.admin_fineart_step(uuid, text, text) from public, anon;
grant execute on function public.admin_fineart_step(uuid, text, text) to authenticated;

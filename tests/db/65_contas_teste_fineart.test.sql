-- Contas de teste do admin, isolamento das obras de teste, Printile simulada e etapas do fine art.
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.espera_erro($$select public.admin_test_credentials('buyer')$$, 'restrito', 'só admin pega as credenciais de teste');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select set_config('t.cr', public.admin_test_credentials('buyer')::text, false);
reset role;
select pg_temp.confere((select (j->>'email') = 'teste.colecionador@demo.ponci.art' and not (j->>'exists')::boolean and public._cpf_valid(j->>'cpf') and length(j->>'password') > 20
  and jsonb_typeof(j->'docs') = 'array' from (select current_setting('t.cr')::jsonb j) x), 'credenciais novas: e-mail de teste, CPF válido, senha forte e documentos a aceitar');
select pg_temp.confere((select uses_left >= 1 and auto_approve from public.invites where code = 'PONCI-TESTE-COLECAO'), 'convite da conta de teste pronto');
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select pg_temp.confere((public.admin_test_credentials('buyer')->>'password') = (current_setting('t.cr')::jsonb->>'password'), 'a senha fica a mesma (cofre)');
reset role;

-- obra de conta de teste não aparece para membro real
set session_replication_role = replica;
insert into public.works(id,slug,artist_id,title,year,cat,medium,h,w,price,status,description) values
 ('00000000-0000-0000-0000-0000000a0f01','teste-isolada','00000000-0000-0000-0000-0000000000a1','Obra de teste',2026,'painting','Óleo',50,40,3000,'published','{"D."}');
set session_replication_role = origin;
update auth.users set email = 'artista.real@exemplo.com' where id = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.como('00000000-0000-0000-0000-0000000000c1','artista.real@exemplo.com');
set role authenticated;
select pg_temp.confere((select count(*) = 0 from public.works where id = '00000000-0000-0000-0000-0000000a0f01'), 'membro real não vê obra de conta de teste');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select count(*) = 1 from public.works where id = '00000000-0000-0000-0000-0000000a0f01'), 'conta de teste vê obra de teste');
reset role;

-- quadro comprado por conta de teste: Printile simulada
set session_replication_role = replica;
insert into public.print_orders(id, offer_id, work_id, artist_id, buyer_id, product_id, size_id, product_name, size_label, w_cm, h_cm, price_cents, artist_fee_cents, breakdown,
  edition, signed, numbered, ship_to, status, supplier_api, master_path, orientation, frame_color)
select '00000000-0000-0000-0000-0000000a0f02', o.id, o.work_id, o.artist_id, '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e3',
  'Quadro com moldura', '20 × 30', 20, 30, 10000, 3000, '{}', 'open', false, false, '{"name":"Bia Teste"}', 'in_production', 'printile', 'x/y.jpg', 'v', 'Preta'
from public.print_offers o where o.work_id = '00000000-0000-0000-0000-0000000a0d01';
set session_replication_role = origin;
select public._printile_send('00000000-0000-0000-0000-0000000a0f02');
select pg_temp.confere((select supplier_order_id like 'TESTE-%' and supplier_req_id is null from public.print_orders where id = '00000000-0000-0000-0000-0000000a0f02'), 'conta de teste: nada vai para a Printile, envio simulado');
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select pg_temp.confere(public.admin_test_advance_print('00000000-0000-0000-0000-0000000a0f02') = 'in_production', 'admin avança: em produção');
select pg_temp.confere(public.admin_test_advance_print('00000000-0000-0000-0000-0000000a0f02') = 'shipped', 'admin avança: despachado');
select pg_temp.confere(public.admin_test_advance_print('00000000-0000-0000-0000-0000000a0f02') = 'delivered', 'admin avança: entregue');
reset role;
select pg_temp.confere((select status = 'delivered' and tracking_code like 'TESTE%' from public.print_orders where id = '00000000-0000-0000-0000-0000000a0f02'), 'pedido de teste percorre o fluxo inteiro');

-- fine art: etapas na gráfica
set session_replication_role = replica;
insert into public.print_orders(id, offer_id, work_id, artist_id, buyer_id, product_id, size_id, product_name, size_label, w_cm, h_cm, price_cents, artist_fee_cents, breakdown,
  edition, signed, numbered, ship_to, status)
select '00000000-0000-0000-0000-0000000a0f03', offer_id, work_id, artist_id, buyer_id, product_id, size_id, product_name, size_label, w_cm, h_cm, price_cents, artist_fee_cents, breakdown, edition, signed, numbered, ship_to, 'in_production'
from public.print_orders where id = '00000000-0000-0000-0000-0000000a0f02';
set session_replication_role = origin;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select pg_temp.espera_erro($$select public.admin_fineart_step('00000000-0000-0000-0000-0000000a0f02','sent')$$, 'Printile', 'pedido da Printile não usa etapas manuais');
select public.admin_fineart_step('00000000-0000-0000-0000-0000000a0f03','sent','WP-123');
select public.admin_fineart_step('00000000-0000-0000-0000-0000000a0f03','ready');
reset role;
select pg_temp.confere((select sent_to_supplier_at is not null and printing_at is not null and ready_at is not null and supplier_ref = 'WP-123' from public.print_orders where id = '00000000-0000-0000-0000-0000000a0f03'), 'fine art: etapas registradas com data e número da gráfica');

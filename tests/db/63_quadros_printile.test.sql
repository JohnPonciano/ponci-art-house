-- Quadros pela Printile: formato da obra, cor da moldura, pedido enviado sozinho para a Printile e rastreio de volta.
-- Usa membros de 10_ (artista a1, colecionadora b1, admin f1), o papel fine art de 50_ e o checkout de 60_.
-- Aqui a artista e a colecionadora fazem papel de contas reais (contas @demo têm a Printile simulada); no fim voltam a ser demo.
update auth.users set email = replace(email, '@demo.ponci.art', '@exemplo.com') where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1');
set session_replication_role = replica;
insert into public.works(id,slug,artist_id,title,year,cat,medium,h,w,price,status,description,original_for_sale) values
 ('00000000-0000-0000-0000-0000000a0d01','quadro-1','00000000-0000-0000-0000-0000000000a1','Obra 2 por 3',2026,'painting','Arte digital',90,60,0,'published','{"D."}',false);
set session_replication_role = origin;
insert into public.print_suppliers(id,name,api) values ('00000000-0000-0000-0000-0000000000e1','Printile','printile');
insert into public.print_products(id,name,finish,min_dpi,kind,frame,colors,signable,aspect_strict,sort) values
 ('00000000-0000-0000-0000-0000000000e2','Quadro com moldura','Moldura tradicional',150,'quadro','tradicional','{Preta,Branca}',false,true,20);
insert into public.print_sizes(id,label,w_cm,h_cm) values
 ('00000000-0000-0000-0000-0000000000e3','20 × 30',20,30), ('00000000-0000-0000-0000-0000000000e4','30 × 40',30,40);
insert into public.print_costs(supplier_id,product_id,size_id,print_cents,shipping_cents) values
 ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3',3500,3000),
 ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e4',4500,3000);
insert into public.printile_variants(product_id,size_id,orientation,color,variant_id) values
 ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3','v','Preta','var-v-preta'),
 ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3','v','Branca','var-v-branca');
select set_config('t.fa', (select id::text from public.print_products where name = 'Papel Teste 300g'), false);
select set_config('t.fa4', (select id::text from public.print_sizes where label = 'A4'), false);

-- ===== artista =====
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select count(*) = 2 from public.print_product_sizes() where product_id = '00000000-0000-0000-0000-0000000000e2'), 'artista vê os tamanhos de cada quadro, sem o custo');
select set_config('t.of', public.save_print_offer('00000000-0000-0000-0000-0000000a0d01','open',null,true,false,
  format('[{"product":"00000000-0000-0000-0000-0000000000e2","size":"00000000-0000-0000-0000-0000000000e3","fee_cents":3000},{"product":"00000000-0000-0000-0000-0000000000e2","size":"00000000-0000-0000-0000-0000000000e4","fee_cents":4000},{"product":"%s","size":"%s","fee_cents":6000}]', current_setting('t.fa'), current_setting('t.fa4'))::jsonb,
  '00000000-0000-0000-0000-0000000000a1/q1.png', 3000, 4500)::text, false);
select pg_temp.espera_erro($$select public.print_authorization_preview(current_setting('t.of')::uuid)$$, 'Recorte a obra', '30 × 40 numa obra 2:3 sem recorte é recusado');
select public.save_print_offer('00000000-0000-0000-0000-0000000a0d01','open',null,true,false,
  format('[{"product":"00000000-0000-0000-0000-0000000000e2","size":"00000000-0000-0000-0000-0000000000e3","fee_cents":3000},{"product":"%s","size":"%s","fee_cents":6000}]', current_setting('t.fa'), current_setting('t.fa4'))::jsonb, null, null, null);
select set_config('t.pv', (public.print_authorization_preview(current_setting('t.of')::uuid))::text, false);
select pg_temp.confere((select (z->'quote'->>'signed_extra')::int = 0 from jsonb_array_elements(current_setting('t.pv')::jsonb->'terms'->'sizes') z where z->>'kind' = 'quadro'), 'quadro não soma custo de assinatura');
select pg_temp.confere((current_setting('t.pv')::jsonb->>'body') like '%sem assinatura%' and (current_setting('t.pv')::jsonb->>'body') like '%arquivo-mestre seja enviado%', 'autorização diz que o quadro vai sem assinatura e que o arquivo vai para a gráfica');
select public.publish_print_offer(current_setting('t.of')::uuid, current_setting('t.pv')::jsonb->>'sha256');
reset role;

-- ===== comprador =====
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select not signed and kind = 'quadro' and colors = '{Preta,Branca}' and frame = 'tradicional' from public.work_print_options('00000000-0000-0000-0000-0000000a0d01') where kind = 'quadro'), 'comprador vê o quadro com as cores da moldura, sem assinatura');
select pg_temp.confere((select signed from public.work_print_options('00000000-0000-0000-0000-0000000a0d01') where kind = 'fineart'), 'o fine art da mesma obra continua assinado');
delete from public.cart_items;
select pg_temp.espera_erro($$select public.cart_add('print','00000000-0000-0000-0000-0000000a0d01','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3','Roxa')$$, 'cores de moldura', 'cor que não existe é recusada');
select public.cart_add('print','00000000-0000-0000-0000-0000000a0d01','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3','preta');
select pg_temp.confere((select label like '%moldura preta%' and available from public.cart_view()), 'sacola mostra a cor da moldura');
select public.cart_add('print','00000000-0000-0000-0000-0000000a0d01','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3','Branca');
select pg_temp.confere((select count(*) = 2 from public.cart_items), 'mesma obra e tamanho em duas cores são dois itens');
delete from public.cart_items where frame_color = 'Branca';
select set_config('t.ck', (public.checkout_create(null, null, null, pg_temp.frete(3100, 'ship_qt_abc'), 'eco'))->>'id', false);
reset role;
select set_config('t.po', (select id::text from public.print_orders where checkout_id = current_setting('t.ck')::uuid), false);
select pg_temp.confere((select frame_color = 'Preta' and orientation = 'v' and master_path like '%q1.png' and supplier_api = 'printile' and not signed
  from public.print_orders where id = current_setting('t.po')::uuid), 'pedido guarda cor, orientação, arquivo e que é da Printile');

-- ===== pago sem a chave: espera; com a chave: vai sozinho =====
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select public.admin_checkout_mark_paid(current_setting('t.ck')::uuid, 'pix teste');
reset role;
select pg_temp.confere((select status = 'in_production' and supplier_error like '%chave da Printile%' and supplier_req_id is null from public.print_orders where id = current_setting('t.po')::uuid), 'pago sem chave: fica em produção, avisando que falta a chave');
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select pg_temp.espera_erro($$select public.admin_printile_set_key('abc')$$, 'prtl_', 'chave fora do formato é recusada');
select pg_temp.confere(public.admin_printile_set_key('prtl_live_chaveteste123') = 1, 'conectar a chave envia o pedido que esperava');
reset role;
select set_config('t.rq', (select supplier_req_id::text from public.print_orders where id = current_setting('t.po')::uuid), false);
select pg_temp.confere((select r.url like '%/api/public/v1/orders' and r.headers->>'Idempotency-Key' = po.ref and r.headers->>'Authorization' = 'Bearer prtl_live_chaveteste123'
    and r.body->'items'->0->>'variant_id' = 'var-v-preta' and r.body->>'external_id' = po.ref
    and r.body->'items'->0->>'art_url' like '%/functions/v1/print-file?o=' || po.id || '&t=' || po.file_token and length(po.file_token) = 48
    and r.body->'shipping'->>'mode' = 'printile' and r.body->'shipping'->>'quote_id' = 'ship_qt_abc' and r.body->'shipping_address' ? 'cep'
  from net.reqs r, public.print_orders po where r.id = current_setting('t.rq')::bigint and po.id = current_setting('t.po')::uuid), 'ordem enviada com a variação certa, arquivo com token e chave de idempotência');
insert into net._http_response(id, status_code, content) values (current_setting('t.rq')::bigint, 201, '{"data":{"id":"prt-uuid-1","number":"PRT-AB12CD","status":"synced"},"warnings":[]}');
select public._printile_collect();
select pg_temp.confere((select supplier_order_id = 'prt-uuid-1' and supplier_ref = 'PRT-AB12CD' and supplier_status = 'synced' and supplier_error is null and supplier_req_id is null
  from public.print_orders where id = current_setting('t.po')::uuid), 'resposta da Printile grava o número da ordem');
select public._printile_send(current_setting('t.po')::uuid);
select pg_temp.confere((select supplier_req_id is null from public.print_orders where id = current_setting('t.po')::uuid), 'não manda a mesma ordem duas vezes');

-- ===== status e rastreio de volta =====
update public.print_orders set supplier_checked_at = now() - interval '3 hours' where id = current_setting('t.po')::uuid;
select public._printile_poll();
select set_config('t.ch', (select supplier_check_req_id::text from public.print_orders where id = current_setting('t.po')::uuid), false);
select pg_temp.confere((select url like '%/orders/prt-uuid-1' from net.reqs where id = current_setting('t.ch')::bigint), 'verificação periódica consulta a ordem');
insert into net._http_response(id, status_code, content) values (current_setting('t.ch')::bigint, 200, '{"data":{"id":"prt-uuid-1","status":"shipped","tracking_code":"AA123456789BR"}}');
select public._printile_collect();
select pg_temp.confere((select status = 'shipped' and tracking_code = 'AA123456789BR' and shipped_at is not null from public.print_orders where id = current_setting('t.po')::uuid), 'despachado: comprador vê o rastreio');
update public.print_orders set supplier_checked_at = now() - interval '1 minute' where id = current_setting('t.po')::uuid;
set role anon;
select public.printile_notify('PRT-AB12CD');
select public.printile_notify('x; drop');
reset role;
select pg_temp.confere((select supplier_check_req_id is not null from public.print_orders where id = current_setting('t.po')::uuid), 'aviso da Printile só dispara uma consulta à API');
insert into net._http_response(id, status_code, content) select supplier_check_req_id, 200, '{"data":{"status":"delivered","tracking_code":"AA123456789BR"}}' from public.print_orders where id = current_setting('t.po')::uuid;
select public._printile_collect();
select pg_temp.confere((select status = 'delivered' and delivered_at is not null from public.print_orders where id = current_setting('t.po')::uuid), 'entregue');
select pg_temp.confere(not has_function_privilege('anon', 'public._printile_send(uuid)', 'execute') and not has_function_privilege('authenticated', 'public._printile_key()', 'execute'), 'envio e chave fora da API');
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select from_cents = (select min(price_cents) from public.work_print_options('00000000-0000-0000-0000-0000000a0d01')) from public.print_min_prices() where work_id = '00000000-0000-0000-0000-0000000a0d01'), 'galeria recebe o menor preço de print da obra');
reset role;

-- ===== recorte: a artista recorta a obra 2:3 para o quadro 30 × 40 (3:4) =====
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.espera_erro($$select public.set_print_crop('00000000-0000-0000-0000-0000000a0d01','0.750','{"path":"00000000-0000-0000-0000-0000000000a1/c.jpg","w":3000,"h":3000,"x":0,"y":0,"cw":1,"ch":0.67}')$$, 'formato escolhido', 'recorte fora do formato é recusado');
select pg_temp.espera_erro($$select public.set_print_crop('00000000-0000-0000-0000-0000000a0d01','0.750','{"path":"outra/c.jpg","w":3000,"h":4000,"x":0,"y":0,"cw":1,"ch":0.89}')$$, 'Arquivo inválido', 'recorte só na pasta da artista');
select public.set_print_crop('00000000-0000-0000-0000-0000000a0d01','0.750','{"path":"00000000-0000-0000-0000-0000000000a1/c34.jpg","w":3000,"h":4000,"x":0,"y":0.05,"cw":1,"ch":0.8889}');
reset role;
select pg_temp.confere((select status = 'active' from public.print_offers where id = current_setting('t.of')::uuid), 'recorte de um formato fora da oferta não tira os prints de venda');
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select public.save_print_offer('00000000-0000-0000-0000-0000000a0d01','open',null,true,false,
  '[{"product":"00000000-0000-0000-0000-0000000000e2","size":"00000000-0000-0000-0000-0000000000e3","fee_cents":3000},{"product":"00000000-0000-0000-0000-0000000000e2","size":"00000000-0000-0000-0000-0000000000e4","fee_cents":4000}]', null, null, null);
select set_config('t.pv2', (public.print_authorization_preview(current_setting('t.of')::uuid))::text, false);
select pg_temp.confere((current_setting('t.pv2')::jsonb->>'body') like '%recorte que eu defini%', 'autorização diz que o quadro usa o recorte da artista');
select public.publish_print_offer(current_setting('t.of')::uuid, current_setting('t.pv2')::jsonb->>'sha256');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select public.set_print_crop('00000000-0000-0000-0000-0000000a0d01','0.750','{"path":"00000000-0000-0000-0000-0000000000a1/c34.jpg","w":3000,"h":4000,"x":0,"y":0.05,"cw":1,"ch":0.8889}');
reset role;
select pg_temp.confere((select status = 'draft' from public.print_offers where id = current_setting('t.of')::uuid), 'mudar o recorte de um formato à venda tira os prints da vitrine até autorizar de novo');
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select set_config('t.pv3', (public.print_authorization_preview(current_setting('t.of')::uuid))::text, false);
select public.publish_print_offer(current_setting('t.of')::uuid, current_setting('t.pv3')::jsonb->>'sha256');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select crop is not null and not (crop ? 'path') and (crop->>'y')::numeric = 0.05 from public.work_print_options('00000000-0000-0000-0000-0000000a0d01') where size_id = '00000000-0000-0000-0000-0000000000e4'), 'comprador recebe a posição do recorte (sem o arquivo)');
select pg_temp.confere((select crop is null from public.work_print_options('00000000-0000-0000-0000-0000000a0d01') where size_id = '00000000-0000-0000-0000-0000000000e3'), 'no formato da obra, sem recorte');
delete from public.cart_items;
select public.cart_add('print','00000000-0000-0000-0000-0000000a0d01','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e4','Branca');
select set_config('t.ck2', (public.checkout_create(null, null, null, pg_temp.frete(), 'fast'))->>'id', false);
reset role;
select pg_temp.confere((select master_path like '%c34.jpg' and orientation = 'v' from public.print_orders where checkout_id = current_setting('t.ck2')::uuid), 'pedido do 30 × 40 usa o arquivo recortado');

update auth.users set email = replace(email, '@exemplo.com', '@demo.ponci.art') where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1');

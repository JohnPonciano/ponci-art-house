-- Pedido de edição de obra publicada: artista pede, obra segue igual até a curadoria aprovar.
set session_replication_role = replica;
insert into public.works(id,slug,artist_id,title,year,cat,medium,h,w,price,status,description) values
 ('00000000-0000-0000-0000-0000000a0e01','edicao-1','00000000-0000-0000-0000-0000000000a1','Título antigo',2025,'painting','Óleo',50,40,3000,'published','{"Descrição antiga."}'),
 ('00000000-0000-0000-0000-0000000a0e02','edicao-2','00000000-0000-0000-0000-0000000000a1','Em curadoria',2025,'painting','Óleo',50,40,3000,'review','{"D."}');
set session_replication_role = origin;

select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.espera_erro($$select public.request_work_edit('00000000-0000-0000-0000-0000000a0e02','{"title":"X"}')$$, 'curadoria', 'obra em curadoria edita direto, sem pedido');
select pg_temp.espera_erro($$select public.request_work_edit('00000000-0000-0000-0000-0000000a0e01','{"title":"Título antigo"}')$$, 'Nada mudou', 'pedido sem mudança é recusado');
select pg_temp.espera_erro($$select public.request_work_edit('00000000-0000-0000-0000-0000000a0e01','{"image_path":"outra-pessoa/x.jpg"}')$$, 'Imagem inválida', 'foto fora da pasta da artista é recusada');
select set_config('t.e1', public.request_work_edit('00000000-0000-0000-0000-0000000a0e01','{"title":"Título novo","year":2025,"h":60,"description":"Primeiro parágrafo.\n\nSegundo parágrafo."}','arrumei o título')::text, false);
select pg_temp.confere((select changes = '{"title":"Título novo","h":60,"description":["Primeiro parágrafo.","Segundo parágrafo."]}'::jsonb from public.work_edits where id = current_setting('t.e1')::uuid), 'guarda só o que mudou');
select pg_temp.confere((select title = 'Título antigo' and status = 'published' from public.works where id = '00000000-0000-0000-0000-0000000a0e01'), 'obra continua publicada e igual até a aprovação');
select set_config('t.e2', public.request_work_edit('00000000-0000-0000-0000-0000000a0e01','{"title":"Título novíssimo","medium":"Óleo e ouro"}')::text, false);
select pg_temp.confere((select status = 'cancelled' from public.work_edits where id = current_setting('t.e1')::uuid) and (select count(*) = 1 from public.work_edits where work_id = '00000000-0000-0000-0000-0000000a0e01' and status = 'pending'), 'novo pedido substitui o anterior');
select pg_temp.espera_erro(format($$select public.admin_decide_work_edit(%L, true)$$, current_setting('t.e2')), 'restrito', 'artista não aprova a própria edição');
reset role;

select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select pg_temp.espera_erro(format($$select public.admin_decide_work_edit(%L, false, '')$$, current_setting('t.e2')), 'Explique', 'recusar exige motivo');
select public.admin_decide_work_edit(current_setting('t.e2')::uuid, true);
reset role;
select pg_temp.confere((select title = 'Título novíssimo' and medium = 'Óleo e ouro' and h = 50 and status = 'published' from public.works where id = '00000000-0000-0000-0000-0000000a0e01'), 'aprovada: a mudança entra na obra');
select pg_temp.confere((select status = 'approved' and decided_at is not null from public.work_edits where id = current_setting('t.e2')::uuid), 'pedido fica como aprovado');

select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select set_config('t.e3', public.request_work_edit('00000000-0000-0000-0000-0000000a0e01','{"edition":"Série Azul"}')::text, false);
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select public.admin_decide_work_edit(current_setting('t.e3')::uuid, false, 'A série precisa vir com o número.');
reset role;
select pg_temp.confere((select edition is null from public.works where id = '00000000-0000-0000-0000-0000000a0e01') and (select status = 'rejected' and reason like 'A série%' from public.work_edits where id = current_setting('t.e3')::uuid), 'recusada: obra não muda e a artista vê o motivo');
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select count(*) = 0 from public.work_edits), 'colecionador não vê pedidos de edição');
reset role;

-- ===== ocultar e remover =====
set session_replication_role = replica;
insert into public.works(id,slug,artist_id,title,year,cat,medium,h,w,price,status,description) values
 ('00000000-0000-0000-0000-0000000a0e03','ocultar-1','00000000-0000-0000-0000-0000000000a1','Para ocultar',2025,'painting','Óleo',50,40,3000,'published','{"D."}'),
 ('00000000-0000-0000-0000-0000000a0e04','remover-1','00000000-0000-0000-0000-0000000000a1','Para remover',2025,'painting','Óleo',50,40,3000,'published','{"D."}');
set session_replication_role = origin;
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select public.set_work_hidden('00000000-0000-0000-0000-0000000a0e03', true);
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select count(*) = 0 from public.works where id = '00000000-0000-0000-0000-0000000a0e03'), 'obra oculta some para quem não comprou');
select pg_temp.espera_erro($$select public.cart_add('original','00000000-0000-0000-0000-0000000a0e03')$$, 'tirou esta obra', 'obra oculta não entra na sacola');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select hidden_at is not null from public.works where id = '00000000-0000-0000-0000-0000000a0e03'), 'a artista continua vendo a obra oculta');
select public.set_work_hidden('00000000-0000-0000-0000-0000000a0e03', false);
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.confere((select count(*) = 1 from public.works where id = '00000000-0000-0000-0000-0000000a0e03'), 'mostrar de novo: volta para a galeria');
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.confere(public.remove_work('00000000-0000-0000-0000-0000000a0e04') = 'deleted', 'sem vendas: remover apaga');
select pg_temp.confere(not exists(select 1 from public.works where id = '00000000-0000-0000-0000-0000000a0e04'), 'obra apagada');
-- obra com venda no histórico (do teste de checkout): arquiva
select set_config('t.sold', (select w.id::text from public.works w where w.artist_id = auth.uid() and exists(select 1 from public.orders o where o.work_id = w.id and o.stage >= 1) limit 1), false);
reset role;
update public.orders set stage = 3 where work_id = current_setting('t.sold')::uuid and cancelled_at is null;
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.confere(public.remove_work(current_setting('t.sold')::uuid) = 'archived', 'com vendas: remover arquiva');
select pg_temp.espera_erro(format($$select public.set_work_hidden(%L, false)$$, current_setting('t.sold')), 'removida', 'arquivada não volta para a galeria');
select pg_temp.espera_erro($$select public.set_work_hidden('00000000-0000-0000-0000-0000000a0e02', true)$$, 'curadoria', 'obra em curadoria não tem o que ocultar');
reset role;
select pg_temp.confere((select archived_at is not null and hidden_at is not null from public.works where id = current_setting('t.sold')::uuid), 'arquivada fica oculta e guardada');

-- ===== edição muda o que vende e o preço =====
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.espera_erro($$select public.request_work_edit('00000000-0000-0000-0000-0000000a0e03','{"original_for_sale":true,"price":0}')$$, 'preço do original', 'vender original exige preço');
select set_config('t.e4', public.request_work_edit('00000000-0000-0000-0000-0000000a0e03','{"original_for_sale":false}')::text, false);
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select public.admin_decide_work_edit(current_setting('t.e4')::uuid, true);
reset role;
select pg_temp.confere((select not original_for_sale from public.works where id = '00000000-0000-0000-0000-0000000a0e03'), 'aprovado: vira só print');
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select set_config('t.e5', public.request_work_edit('00000000-0000-0000-0000-0000000a0e03','{"original_for_sale":true,"price":60}')::text, false);
reset role;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select public.admin_decide_work_edit(current_setting('t.e5')::uuid, true);
reset role;
select pg_temp.confere((select original_for_sale and price = 60 from public.works where id = '00000000-0000-0000-0000-0000000a0e03'), 'aprovado: volta a vender o original por R$ 60');

-- Obra só print: aparece, aceita print, recusa compra do original.
set session_replication_role = replica;
insert into public.works(id,slug,artist_id,title,year,cat,medium,h,w,price,status,description,original_for_sale) values
 ('00000000-0000-0000-0000-00000000ff01','so-print-1','00000000-0000-0000-0000-0000000000a1','Só Print Um',2026,'painting','Óleo',50,40,0,'published','{"D."}',false);
set session_replication_role = origin;
select pg_temp.confere((select original_for_sale from public.works where slug = 'loja-1'), 'obra nova continua com o original à venda por padrão');
select pg_temp.espera_erro($$update public.works set price = 0 where slug = 'loja-1'$$, 'works_price_check', 'obra com original à venda precisa de preço');
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.espera_erro($$select public.cart_add('original', '00000000-0000-0000-0000-00000000ff01')$$, 'só print', 'original de obra só print não entra na sacola');
select pg_temp.espera_erro($$select public.reserve_work('00000000-0000-0000-0000-00000000ff01')$$, 'só print', 'nem pode ser comprado direto');
reset role;
select pg_temp.confere((select count(*) = 0 from public.orders where work_id = '00000000-0000-0000-0000-00000000ff01'), 'nenhum pedido criado');
select pg_temp.confere(not has_function_privilege('anon', 'public._original_for_sale_guard()', 'execute'), 'trava fora da API');
-- sem preço mínimo
update public.works set price = 120 where slug = 'loja-1';
select pg_temp.confere((select price = 120 from public.works where slug = 'loja-1'), 'original pode custar menos de R$ 500');
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.espera_erro($$select public.update_work_price('00000000-0000-0000-0000-00000000ee03', 0)$$, 'Informe um preço', 'preço zero é recusado');
reset role;

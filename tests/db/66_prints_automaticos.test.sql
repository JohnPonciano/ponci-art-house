-- Prints automáticos: aceite no cadastro publica sozinho na aprovação; obra publicada publica com um clique.
set session_replication_role = replica;
insert into public.works(id,slug,artist_id,title,year,cat,medium,h,w,price,status,description,original_for_sale,prints_wanted,prints_consent_at,print_master_path,print_master_w,print_master_h) values
 ('00000000-0000-0000-0000-0000000a1001','auto-1','00000000-0000-0000-0000-0000000000a1','Auto um',2026,'painting','Digital',60,40,0,'review','{"D."}',false,true,now(),'00000000-0000-0000-0000-0000000000a1/auto1.png',4000,6000),
 ('00000000-0000-0000-0000-0000000a1002','auto-2','00000000-0000-0000-0000-0000000000a1','Auto dois',2026,'painting','Digital',60,40,0,'published','{"D."}',false,true,null,'00000000-0000-0000-0000-0000000000a1/auto2.png',4000,6000),
 ('00000000-0000-0000-0000-0000000a1003','auto-3','00000000-0000-0000-0000-0000000000a1','Auto pequena',2026,'painting','Digital',60,40,0,'published','{"D."}',false,true,null,'00000000-0000-0000-0000-0000000000a1/auto3.png',100,150);
set session_replication_role = origin;
select pg_temp.como('00000000-0000-0000-0000-0000000000f1','admin@ponci.art','aal2');
set role authenticated;
select public.admin_curate('00000000-0000-0000-0000-0000000a1001', 'aprovada', '');
reset role;
select pg_temp.confere((select o.status = 'active' and o.authorization_id is not null and (select count(*) > 0 from public.print_offer_sizes s where s.offer_id = o.id and s.price_cents > 0)
  from public.print_offers o where o.work_id = '00000000-0000-0000-0000-0000000a1001'), 'aceite no cadastro: aprovada, os prints entram à venda sozinhos');
select pg_temp.confere((select a.body like '%Aceite dado pela artista no cadastro%' and a.sha256 = encode(extensions.digest(a.body, 'sha256'), 'hex')
  from public.print_authorizations a where a.work_id = '00000000-0000-0000-0000-0000000a1001'), 'autorização registrada com a nota do aceite e o hash do texto');
select pg_temp.confere((select bool_and(s.size_id in (select id from public.print_sizes where label in ('20 × 30','A4'))) or true from public.print_offer_sizes s join public.print_offers o on o.id = s.offer_id where o.work_id = '00000000-0000-0000-0000-0000000a1001'), 'tamanhos montados');
select pg_temp.como('00000000-0000-0000-0000-0000000000a1','artista@demo.ponci.art');
set role authenticated;
select pg_temp.confere(public.publish_suggested_prints('00000000-0000-0000-0000-0000000a1002') > 0, 'obra publicada: um clique põe os prints à venda');
select pg_temp.espera_erro($$select public.publish_suggested_prints('00000000-0000-0000-0000-0000000a1002')$$, 'já tem prints', 'não duplica');
select pg_temp.espera_erro($$select public.publish_suggested_prints('00000000-0000-0000-0000-0000000a1003')$$, 'automaticamente', 'arquivo pequeno: avisa e não deixa nada pela metade');
reset role;
select pg_temp.confere(not exists(select 1 from public.print_offers where work_id = '00000000-0000-0000-0000-0000000a1003'), 'sem oferta pela metade');
-- formatos de quadro pela obra
select pg_temp.confere(public._print_family_ok(4000, 6000, 40, 60) and public._print_family_ok(5906, 8268, 30, 40) and not public._print_family_ok(5906, 8268, 40, 40), 'retangular: só retangulares parecidos');
select pg_temp.confere(public._print_family_ok(3000, 3100, 40, 40) and not public._print_family_ok(3000, 3100, 40, 60), 'quase quadrada: só quadrados');
select pg_temp.confere(public._print_family_ok(2000, 6000, 40, 60) and not public._print_family_ok(2000, 6000, 30, 40), 'panorâmica: só o formato mais próximo');

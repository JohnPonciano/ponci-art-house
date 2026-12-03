-- Frete pelo CEP: cotação vale só para a mesma sacola e dentro do prazo; o frete entra no total, no Mercado Pago e no pedido da Printile.
select pg_temp.confere(public._ship_fallback('fineart', 30, 40, 0) = 2900 and public._ship_fallback('fineart', 60, 90, 0) = 4900 and public._ship_fallback('quadro', 30, 40, 4500) = 4500, 'reserva: tubo pelo maior lado, quadro pelo frete antigo');

select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
delete from public.cart_items;
select pg_temp.espera_erro($$select public._shipping_context(auth.uid())$$, 'permission denied', 'comprador não lê o contexto (tem as chaves)');
select pg_temp.confere((select count(*) = 0 from public.ship_settings), 'comprador não vê a configuração do frete');
select public.cart_add('print','00000000-0000-0000-0000-0000000a0d01','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3','Preta');
select pg_temp.espera_erro($$select public.checkout_create(null, null, null)$$, 'recalculado', 'print sem cotação não fecha');
select set_config('t.q', pg_temp.frete(2800, 'ship_qt_x1')::text, false);
select public.cart_add('print','00000000-0000-0000-0000-0000000a0d01','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3','Branca');
select pg_temp.espera_erro($$select public.checkout_create(null, null, null, current_setting('t.q')::uuid, 'eco')$$, 'recalculado', 'sacola mudou: cotação não vale');
delete from public.cart_items where frame_color = 'Branca';
select pg_temp.espera_erro($$select public.checkout_create(null, null, null, current_setting('t.q')::uuid, 'turbo')$$, 'opção de frete', 'opção inexistente recusada');
reset role;
update public.shipping_quotes set expires_at = now() - interval '1 minute' where id = current_setting('t.q')::uuid;
select pg_temp.como('00000000-0000-0000-0000-0000000000b1','colecionadora@demo.ponci.art');
set role authenticated;
select pg_temp.espera_erro($$select public.checkout_create(null, null, null, current_setting('t.q')::uuid, 'eco')$$, 'recalculado', 'cotação vencida recusada');
select set_config('t.ck', (public.checkout_create('https://ponci.art', null, null, pg_temp.frete(2800, 'ship_qt_x2'), 'fast'))->>'id', false);
reset role;
select pg_temp.confere((select c.shipping_cents = 4800 and c.total_cents = 4800 + (select sum(price_cents) from public.print_orders where checkout_id = c.id) and c.shipping->>'label' = 'Expresso (SEDEX)'
  from public.checkouts c where c.id = current_setting('t.ck')::uuid), 'expresso: frete no total e no pedido');
select pg_temp.confere((select ship is null from public.print_orders where checkout_id = current_setting('t.ck')::uuid), 'opção sem cotação da Printile não leva quote_id');
select pg_temp.confere((select body->'items' @> jsonb_build_array(jsonb_build_object('id', (select ref from public.checkouts where id = current_setting('t.ck')::uuid) || '-FRETE', 'unit_price', 48))
  from net.reqs where url like '%/checkout/preferences' order by id desc limit 1), 'Mercado Pago cobra o frete numa linha');

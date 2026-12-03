-- Funções de apoio dos testes (temporárias, por sessão). Cada verificação imprime OK ou FALHOU.
create or replace function pg_temp.como(uid text, email text, aal text default 'aal1') returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid, false);
  perform set_config('request.jwt.claims', json_build_object('sub',uid,'email',email,'aal',aal)::text, false); end $$;
create or replace function pg_temp.espera_erro(sql text, trecho text, nome text) returns void language plpgsql as $$
begin execute sql; raise notice 'FALHOU %: deveria dar erro', nome;
exception when others then
  if position(trecho in sqlerrm) > 0 then raise notice 'OK %', nome; else raise notice 'FALHOU %: erro inesperado: %', nome, sqlerrm; end if; end $$;
create or replace function pg_temp.confere(cond boolean, nome text) returns void language plpgsql as $$
begin if coalesce(cond, false) then raise notice 'OK %', nome; else raise notice 'FALHOU %', nome; end if; end $$;
-- cotação de frete pronta (o que a função shipping-quote grava), para a sacola atual do usuário logado
create or replace function pg_temp.frete(cents int default 2500, quote text default 'ship_qt_teste') returns uuid language plpgsql security definer as $$
declare v uuid; u uuid := (current_setting('request.jwt.claims', true)::jsonb->>'sub')::uuid;
begin
  insert into public.shipping_quotes(buyer_id, cep, items_hash, options)
  values (u, '01001000', public._cart_ship_hash(u), jsonb_build_object(
    'eco', jsonb_build_object('cents', cents, 'days', 8, 'label', 'Econômico (PAC)', 'groups', jsonb_build_object('printile', jsonb_build_object('quote_id', quote, 'cents', cents))),
    'fast', jsonb_build_object('cents', cents + 2000, 'days', 3, 'label', 'Expresso (SEDEX)')))
  returning id into v;
  return v;
end $$;

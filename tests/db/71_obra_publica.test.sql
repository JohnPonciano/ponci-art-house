-- Página pública da obra: só publicada, visível e de artista real; sem preço; anônimo pode ler.
select set_config('t.w', (select id::text from public.works where status = 'published' and hidden_at is null and archived_at is null order by created_at limit 1), false);
select set_config('t.s', (select slug from public.works where id = current_setting('t.w')::uuid), false);
select set_config('t.a', (select artist_id::text from public.works where id = current_setting('t.w')::uuid), false);
select set_config('t.e', (select email from auth.users where id = current_setting('t.a')::uuid), false);

update auth.users set email = 'demo-x@demo.ponci.art' where id = current_setting('t.a')::uuid;
select pg_temp.confere((select count(*) = 0 from public.public_work(current_setting('t.s'))), 'obra de conta demo não é pública');
select pg_temp.confere(not exists(select 1 from public.public_works_index() where slug = current_setting('t.s')), 'conta demo fora do sitemap');

update auth.users set email = 'artista-real@exemplo.com' where id = current_setting('t.a')::uuid;
select pg_temp.confere((select count(*) = 1 from public.public_work(current_setting('t.s'))), 'obra publicada de artista real é pública');
select pg_temp.confere(exists(select 1 from public.public_works_index() where slug = current_setting('t.s')), 'obra pública no sitemap');
select pg_temp.confere((select artist_name is not null from public.public_work(current_setting('t.s'))), 'traz o nome da artista');
select pg_temp.confere(not exists(select 1 from information_schema.routines r join information_schema.parameters p on p.specific_name = r.specific_name
  where r.routine_schema = 'public' and r.routine_name = 'public_work' and p.parameter_name ilike '%price%'), 'não expõe preço');
select pg_temp.confere(has_function_privilege('anon', 'public.public_work(text)', 'execute'), 'anônimo pode ler a obra pública');

update public.works set hidden_at = now() where id = current_setting('t.w')::uuid;
select pg_temp.confere((select count(*) = 0 from public.public_work(current_setting('t.s'))), 'obra oculta não é pública');
update public.works set hidden_at = null where id = current_setting('t.w')::uuid;
select pg_temp.confere((select count(*) = 0 from public.public_work('slug-que-nao-existe')), 'slug inexistente não retorna nada');

update auth.users set email = current_setting('t.e') where id = current_setting('t.a')::uuid;

-- Obra oculta some da vitrine pública e fica indisponível na sacola.
select set_config('t.w', (select id::text from public.works where status = 'published' and hidden_at is null order by created_at limit 1), false);
select pg_temp.confere((select count(*) = 1 from public.vitrine(24) where id = current_setting('t.w')::uuid), 'publicada aparece na vitrine');
update public.works set hidden_at = now() where id = current_setting('t.w')::uuid;
select pg_temp.confere((select count(*) = 0 from public.vitrine(24) where id = current_setting('t.w')::uuid), 'oculta some da vitrine');
select pg_temp.confere((select (public.network_stats()->>'published')::int = (select count(*) from public.works where status = 'published' and hidden_at is null)), 'contagem ignora oculta');
update public.works set hidden_at = null where id = current_setting('t.w')::uuid;

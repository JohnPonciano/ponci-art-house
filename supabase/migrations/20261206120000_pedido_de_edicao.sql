-- Pedido de edição de obra já publicada (ou vendida): a artista propõe mudanças em título, ano, técnica, medidas,
-- edição, descrição e foto. A obra continua na galeria como está até a curadoria aprovar; aprovada, a mudança entra
-- sozinha. Um pedido aberto por obra (um novo substitui o anterior).

create table if not exists public.work_edits(
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works on delete cascade,
  artist_id uuid not null references public.profiles on delete cascade,
  changes jsonb not null,
  note text not null default '' check (length(note) <= 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists work_edits_pending_uq on public.work_edits(work_id) where status = 'pending';
create index if not exists work_edits_work_idx on public.work_edits(work_id, created_at desc);
alter table public.work_edits enable row level security;
drop policy if exists "edições: artista e admin" on public.work_edits;
create policy "edições: artista e admin" on public.work_edits for select to authenticated
  using (artist_id = (select auth.uid()) or (select public.is_admin()));
drop trigger if exists audit_work_edits on public.work_edits;
create trigger audit_work_edits after insert or update or delete on public.work_edits for each row execute function public._audit();

create or replace function public.request_work_edit(p_work uuid, p jsonb, p_note text default '') returns uuid
language plpgsql security definer set search_path='' as $$
declare wk public.works; c jsonb := '{}'; v_desc jsonb; v uuid; t text; n numeric;
begin
  select * into wk from public.works where id = p_work and artist_id = auth.uid();
  if wk.id is null then raise exception 'Obra não encontrada.' using errcode='P0001'; end if;
  if not public.is_member() then raise exception 'Conta inativa.' using errcode='P0001'; end if;
  if wk.status = 'review' then raise exception 'A obra ainda está em curadoria: edite direto, sem pedido.' using errcode='P0001'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'Pedido inválido.' using errcode='P0001'; end if;

  if p ? 'title' then t := btrim(p->>'title');
    if length(t) not between 1 and 160 then raise exception 'O título precisa ter de 1 a 160 caracteres.' using errcode='P0001'; end if;
    if t <> wk.title then c := c || jsonb_build_object('title', t); end if; end if;
  if p ? 'year' then n := (p->>'year')::numeric;
    if n is null or n < 1900 or n > extract(year from now()) then raise exception 'Ano inválido.' using errcode='P0001'; end if;
    if n::int <> wk.year then c := c || jsonb_build_object('year', n::int); end if; end if;
  if p ? 'medium' then t := btrim(p->>'medium');
    if length(t) not between 2 and 200 then raise exception 'Informe a técnica.' using errcode='P0001'; end if;
    if t <> wk.medium then c := c || jsonb_build_object('medium', t); end if; end if;
  if p ? 'h' then n := round((p->>'h')::numeric);
    if n is null or n < 1 or n > 2000 then raise exception 'Altura inválida.' using errcode='P0001'; end if;
    if n::int <> wk.h then c := c || jsonb_build_object('h', n::int); end if; end if;
  if p ? 'w' then n := round((p->>'w')::numeric);
    if n is null or n < 1 or n > 2000 then raise exception 'Largura inválida.' using errcode='P0001'; end if;
    if n::int <> wk.w then c := c || jsonb_build_object('w', n::int); end if; end if;
  if p ? 'edition' then t := nullif(btrim(coalesce(p->>'edition', '')), '');
    if length(coalesce(t, '')) > 120 then raise exception 'Edição: até 120 caracteres.' using errcode='P0001'; end if;
    if t is distinct from wk.edition then c := c || jsonb_build_object('edition', coalesce(t, '')); end if; end if;
  if p ? 'description' then
    select coalesce(jsonb_agg(btrim(x)) filter (where btrim(x) <> ''), '[]') into v_desc from regexp_split_to_table(coalesce(p->>'description', ''), E'\n+') x;
    if length(coalesce(p->>'description', '')) > 6000 then raise exception 'Descrição longa demais.' using errcode='P0001'; end if;
    if v_desc is distinct from to_jsonb(coalesce(wk.description, '{}')) then c := c || jsonb_build_object('description', v_desc); end if; end if;
  if nullif(p->>'image_path', '') is not null then
    if p->>'image_path' not like auth.uid()::text || '/%' then raise exception 'Imagem inválida.' using errcode='P0001'; end if;
    if p->>'image_path' is distinct from wk.image_path then
      c := c || jsonb_build_object('image_path', p->>'image_path', 'img_w', (p->>'img_w')::int, 'img_h', (p->>'img_h')::int); end if; end if;

  if c = '{}'::jsonb then raise exception 'Nada mudou em relação ao que está publicado.' using errcode='P0001'; end if;
  update public.work_edits set status = 'cancelled', decided_at = now() where work_id = wk.id and status = 'pending';
  insert into public.work_edits(work_id, artist_id, changes, note) values (wk.id, auth.uid(), c, left(btrim(coalesce(p_note, '')), 1000)) returning id into v;
  return v;
end $$;

create or replace function public.cancel_work_edit(p_edit uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.work_edits set status = 'cancelled', decided_at = now() where id = p_edit and artist_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Pedido não encontrado ou já decidido.' using errcode='P0001'; end if;
end $$;

create or replace function public.admin_decide_work_edit(p_edit uuid, p_approve boolean, p_reason text default '') returns void
language plpgsql security definer set search_path='' as $$
declare e public.work_edits; c jsonb; r text := btrim(coalesce(p_reason, ''));
begin
  perform public._require_admin();
  select * into e from public.work_edits where id = p_edit and status = 'pending' for update;
  if e.id is null then raise exception 'Pedido não encontrado ou já decidido.' using errcode='P0001'; end if;
  if not coalesce(p_approve, false) then
    if length(r) < 5 then raise exception 'Explique para a artista por que a edição não foi aceita.' using errcode='P0001'; end if;
    update public.work_edits set status = 'rejected', reason = left(r, 500), decided_at = now() where id = e.id;
    return;
  end if;
  c := e.changes;
  update public.works set
    title = coalesce(c->>'title', title),
    year = coalesce((c->>'year')::int, year),
    medium = coalesce(c->>'medium', medium),
    h = coalesce((c->>'h')::int, h),
    w = coalesce((c->>'w')::int, w),
    edition = case when c ? 'edition' then nullif(c->>'edition', '') else edition end,
    description = case when c ? 'description' then array(select jsonb_array_elements_text(c->'description')) else description end,
    image_path = coalesce(c->>'image_path', image_path),
    img_w = case when c ? 'image_path' then (c->>'img_w')::int else img_w end,
    img_h = case when c ? 'image_path' then (c->>'img_h')::int else img_h end
  where id = e.work_id;
  update public.work_edits set status = 'approved', reason = nullif(left(r, 500), ''), decided_at = now() where id = e.id;
end $$;

revoke execute on function public.request_work_edit(uuid, jsonb, text), public.cancel_work_edit(uuid), public.admin_decide_work_edit(uuid, boolean, text) from public, anon;
grant execute on function public.request_work_edit(uuid, jsonb, text), public.cancel_work_edit(uuid), public.admin_decide_work_edit(uuid, boolean, text) to authenticated;

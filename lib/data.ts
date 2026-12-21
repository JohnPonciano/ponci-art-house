import "server-only";
import { createClient } from "@/lib/supabase/server";

/* "*" em vez de lista fixa: colunas novas (ex.: reproduction) entram sem quebrar antes da migração. */
export const WORK_COLS = "*";
const ARTIST = "artist:profiles!works_artist_id_fkey(id,display_name,city,practice,bio,member_code,accepts_offers)";

/** Comissão vigente do original, em %. Sem a migração de regras comerciais, vale a regra antiga (15%). */
export async function currentCommissionPct(): Promise<number> {
  const sb = await createClient();
  const { data, error } = await sb.rpc("original_commission_pct");
  return error || data == null ? 15 : Number(data);
}

export type Work = {
  id: string; slug: string; no: number; title: string; year: number; cat: string; medium: string; h: number; w: number;
  edition: string | null; price: number; description: string[]; status: string; gen: any; image_path: string | null;
  img_w: number | null; img_h: number | null; created_at: string; artist_id: string; reproduction?: boolean;
  curation_note?: string | null; changes_requested_at?: string | null; depth_cm?: number | null; weight_kg?: number | null; ship_included?: boolean; prints?: boolean; print_from?: number | null;
  original_for_sale?: boolean; hidden_at?: string | null; archived_at?: string | null; prints_wanted?: boolean; print_master_path?: string | null; print_master_w?: number | null; print_master_h?: number | null; prints_consent_at?: string | null;
  artist?: { id: string; display_name: string; city: string; practice: string; bio: string; member_code?: string; accepts_offers?: boolean };
};
export type PEvent = { id: number; actor: string; kind: string; amount: number | null; msg: string; created_at: string };
export type Proposal = {
  id: string; ref: string; status: string; created_at: string; work: Work;
  buyer?: { member_code: string; city: string }; events: PEvent[]; current: number; last: PEvent;
};
export type Signature = { party: string; name: string; signed_at: string; method: string };
export type OrderContract = { id: string; ref: string; sha256: string; signatures: Signature[] };
export type Order = {
  id: string; ref: string; amount: number; via: string; stage: number; created_at: string; delivered_at: string | null; work: Work;
  paid_at?: string | null; shipped_at?: string | null; carrier?: string | null; tracking_code?: string | null;
  cancelled_at?: string | null; cancel_reason?: string | null; payout_at?: string | null; commission_pct?: number | string | null; pay_until?: string | null; checkout_id?: string | null;
  contract?: OrderContract | null;
  buyer?: { member_code: string; city: string; full_name?: string };
};

const one = (x: any) => (Array.isArray(x) ? x[0] : x);
function normProposal(p: any): Proposal {
  const events: PEvent[] = (p.events || []).slice().sort((a: PEvent, b: PEvent) => a.id - b.id);
  const withAmount = [...events].reverse().find((e) => e.amount != null);
  const work = one(p.work); if (work) work.artist = one(work.artist);
  return { ...p, work, buyer: one(p.buyer), events, current: withAmount?.amount ?? 0, last: events[events.length - 1] };
}

export async function worksByArtist(artistId: string): Promise<Work[]> {
  const sb = await createClient();
  const { data } = await sb.from("works").select(WORK_COLS).eq("artist_id", artistId).order("created_at", { ascending: false });
  return (data as any) || [];
}
export async function workBySlug(slug: string): Promise<Work | null> {
  const sb = await createClient();
  const { data } = await sb.from("works").select(`${WORK_COLS},${ARTIST}`).eq("slug", slug).maybeSingle();
  if (!data) return null;
  const w: any = data; w.artist = one(w.artist); return w;
}
export async function catalogue(): Promise<Work[]> {
  const sb = await createClient();
  // obras com prints à venda continuam no acervo mesmo com o original vendido (sem a migração de prints: lista vazia)
  const [po, mp] = await Promise.all([sb.from("print_offers").select("work_id").eq("status", "active"), sb.rpc("print_min_prices")]);
  const withPrints = new Set(((po.data as any[]) || []).map((r) => r.work_id as string));
  const from = new Map(((mp.data as any[]) || []).map((r) => [r.work_id as string, r.from_cents as number]));
  let q = sb.from("works").select(`${WORK_COLS},${ARTIST}`).is("hidden_at", null).order("created_at", { ascending: false });
  // original comprado (aguardando pagamento) ou vendido sai da galeria; se tiver print à venda, fica como "apenas print"
  q = withPrints.size ? q.or(`status.eq.published,and(status.in.(reserved,sold),id.in.(${[...withPrints].join(",")}))`) : q.eq("status", "published");
  const { data } = await q;
  return ((data as any) || []).map((w: any) => ({ ...w, artist: one(w.artist), prints: withPrints.has(w.id), print_from: from.get(w.id) ?? null }));
}
export async function artists() {
  const sb = await createClient();
  const { data } = await sb.from("profiles").select("id,display_name").eq("role", "artist").order("display_name");
  return data || [];
}

const O_SEL = (extraWork = "") =>
  `*,work:works!inner(${WORK_COLS}${extraWork}),buyer:profiles!orders_buyer_id_fkey(member_code,city,private:profile_private(full_name)),contract:contracts(id,ref,sha256,signatures:contract_signatures(party,name,signed_at,method))`;
function normOrder(o: any): Order {
  const work = one(o.work); if (work) work.artist = one(work.artist);
  const b = one(o.buyer);
  return { ...o, work, contract: one(o.contract) || null, buyer: b ? { member_code: b.member_code, city: b.city, full_name: one(b.private)?.full_name } : undefined };
}
export async function ordersForArtist(artistId: string): Promise<Order[]> {
  const sb = await createClient();
  const { data } = await sb.from("orders").select(O_SEL()).eq("work.artist_id", artistId).order("created_at", { ascending: false });
  return ((data as any) || []).map(normOrder);
}
export async function ordersForBuyer(buyerId: string): Promise<Order[]> {
  const sb = await createClient();
  const { data } = await sb.from("orders").select(O_SEL(`,${ARTIST}`)).eq("buyer_id", buyerId).order("created_at", { ascending: false });
  return ((data as any) || []).map(normOrder);
}
export async function favoriteIds(buyerId: string): Promise<string[]> {
  const sb = await createClient();
  const { data } = await sb.from("favorites").select("work_id").eq("buyer_id", buyerId);
  return (data || []).map((f: any) => f.work_id);
}

/* LP (visitante): vitrine sem preço e números da rede */
export async function vitrine(limit = 6) {
  const sb = await createClient();
  const { data } = await sb.rpc("vitrine", { p_limit: limit });
  return (data as any[]) || [];
}
export async function networkStats(): Promise<{ artists: number; buyers: number; published: number }> {
  const sb = await createClient();
  const { data } = await sb.rpc("network_stats");
  return (data as any) || { artists: 0, buyers: 0, published: 0 };
}

/** Histórico da curadoria da artista (decisões e recados). Vazio se a tabela ainda não existir. */
export type CurationEntry = { id: number; work_id: string | null; title: string; decision: "aprovada" | "ajustes" | "recusada" | "reenviada"; note: string; created_at: string };
export async function curationLog(artistId: string, limit = 20): Promise<CurationEntry[]> {
  const sb = await createClient();
  const { data, error } = await sb.from("curation_log").select("id,work_id,title,decision,note,created_at").eq("artist_id", artistId).order("created_at", { ascending: false }).limit(limit);
  return error ? [] : ((data as any) || []);
}

/* ---------- pedido de edição de obra publicada ---------- */
export type WorkEdit = { id: string; work_id: string; changes: Record<string, any>; note: string; status: "pending" | "approved" | "rejected" | "cancelled"; reason: string | null; created_at: string; decided_at: string | null };
/** O pedido de edição mais recente da obra (aberto ou o último decidido). */
export async function lastWorkEdit(workId: string): Promise<WorkEdit | null> {
  const sb = await createClient();
  const { data, error } = await sb.from("work_edits").select("*").eq("work_id", workId).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return error ? null : ((data as WorkEdit) || null);
}
/** Admin: pedidos de edição abertos, com a obra como está agora. */
export async function pendingWorkEdits() {
  const sb = await createClient();
  const { data, error } = await sb.from("work_edits").select(`*,work:works(${WORK_COLS},${ARTIST})`).eq("status", "pending").order("created_at");
  if (error) return [];
  return ((data as any[]) || []).map((e) => { const w = one(e.work); return { ...e, work: w ? { ...w, artist: one(w.artist) } : null }; }) as (WorkEdit & { work: Work | null })[];
}

/* ---------- obra pública (/obra/[slug]): sem login, sem preço, só miniatura ---------- */
export type PublicWork = {
  id: string; slug: string; no: number; title: string; year: number; cat: string; medium: string; h: number; w: number; edition: string | null;
  description: string[]; gen: any; image_path: string | null; img_w: number | null; img_h: number | null; reproduction: boolean;
  original_for_sale: boolean; has_prints: boolean; created_at: string; artist_name: string; artist_city: string | null; artist_practice: string | null;
};
/** Null se a obra não for pública (ou se a migração ainda não estiver aplicada). */
export async function publicWork(slug: string): Promise<PublicWork | null> {
  const sb = await createClient();
  const { data, error } = await sb.rpc("public_work", { p_slug: slug });
  return error ? null : (((data as any[]) || [])[0] as PublicWork) || null;
}
/** Slugs das obras públicas, para o sitemap. Vazio sem a migração. */
export async function publicWorksIndex(): Promise<{ slug: string; created_at: string }[]> {
  const sb = await createClient();
  const { data, error } = await sb.rpc("public_works_index", { p_limit: 5000 });
  return error ? [] : ((data as any[]) || []);
}

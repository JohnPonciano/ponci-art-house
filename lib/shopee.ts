import "server-only";
import { createClient } from "@/lib/supabase/server";

/* Shopee (quadros da Printile): obras escolhidas no CRM, taxas e estado da conexão. */
export type ShopeeStatus = "queued" | "live" | "paused" | "error" | "removed";
export type ShopeeRow = { work_id: string; title: string; slug: string; image_path: string | null; artist: string; hidden: boolean;
  listing: { status: ShopeeStatus; note: string; enabled_at: string; item_id: number | null; error: string | null } | null };
export type ShopeeSettings = { fee_tiers: { upto: number | null; pct: number; fixed: number }[]; min_margin_pct: number; reserve_pct: number; partner_id: number | null; shop_id: number | null; shop_name: string | null; connected_at: string | null; last_error: string | null };

export async function shopeeAdmin(): Promise<{ ready: boolean; settings: ShopeeSettings | null; rows: ShopeeRow[] }> {
  const sb = await createClient();
  const [st, of, ls] = await Promise.all([
    sb.from("shopee_settings").select("*").eq("id", 1).maybeSingle(),
    sb.from("print_offers").select("work_id,sizes:print_offer_sizes(price_cents,product:print_products(kind)),work:works(id,title,slug,image_path,hidden_at,archived_at,artist:profiles!works_artist_id_fkey(display_name))").eq("status", "active"),
    sb.from("shopee_listings").select("*"),
  ]);
  if (st.error) return { ready: false, settings: null, rows: [] };
  const one = (x: any) => (Array.isArray(x) ? x[0] : x) ?? null;
  const lmap = new Map(((ls.data as any[]) || []).map((l) => [l.work_id, l]));
  const rows: ShopeeRow[] = ((of.data as any[]) || [])
    .filter((o) => (o.sizes || []).some((s: any) => s.price_cents != null && one(s.product)?.kind === "quadro"))
    .map((o) => { const w = one(o.work); return w && !w.archived_at ? {
      work_id: w.id, title: w.title, slug: w.slug, image_path: w.image_path, artist: one(w.artist)?.display_name || "", hidden: !!w.hidden_at,
      listing: lmap.get(w.id) ? (({ status, note, enabled_at, item_id, error }) => ({ status, note, enabled_at, item_id, error }))(lmap.get(w.id)) : null } : null; })
    .filter(Boolean) as ShopeeRow[];
  rows.sort((a, b) => Number(!!b.listing && b.listing.status !== "removed") - Number(!!a.listing && a.listing.status !== "removed") || a.title.localeCompare(b.title));
  const s: any = st.data;
  return { ready: true, settings: s ? { ...s, min_margin_pct: Number(s.min_margin_pct), reserve_pct: Number(s.reserve_pct) } : null, rows };
}

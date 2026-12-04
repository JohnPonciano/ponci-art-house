"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Result } from "@/app/actions";

async function rpc(fn: string, args: Record<string, unknown>, revalidate = true): Promise<Result<any>> {
  const sb = await createClient();
  const { data, error } = await sb.rpc(fn, args);
  if (error) return { ok: false, error: error.message };
  if (revalidate) revalidatePath("/admin/shopee");
  return { ok: true, data };
}
export type ShopeeTier = { upto: number | null; pct: number; fixed: number };
export type ShopeeModel = { size: string; finish: string; sku: string; price_cents: number; site_price_cents: number; margin_pct: number; shopee_fee_cents: number; ponci_cents: number; artist_cents: number; weight_kg: number; printile: boolean };
export type ShopeePreview = { ready: boolean; reason: string | null; title: string; description: string; models: ShopeeModel[]; fee_tiers: ShopeeTier[]; min_margin_pct: number; reserve_pct: number; min_ponci_cents: number | null; min_margin: number | null };

export const shopeePreview = async (work: string) => rpc("shopee_listing_preview", { p_work: work }, false) as Promise<Result<ShopeePreview>>;
export const shopeeSet = async (work: string, on: boolean, note = "") => rpc("admin_shopee_set", { p_work: work, p_on: on, p_note: note });
export const shopeeFees = async (tiers: ShopeeTier[], minMargin: number) => rpc("admin_shopee_settings", { p_tiers: tiers, p_min_margin: minMargin });

import { llmsTxt } from "@/lib/ai";
import { currentCommissionPct } from "@/lib/data";
import { fmtPct } from "@/lib/format";

/* /llms.txt: resumo da PONCI em Markdown para assistentes de IA (convenção llmstxt.org). */
export const dynamic = "force-dynamic";

export async function GET() {
  const pct = fmtPct(await currentCommissionPct());
  return new Response(llmsTxt(pct), { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

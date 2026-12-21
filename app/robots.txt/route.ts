import { robotsTxt } from "@/lib/ai";

/* robots.txt gerado de lib/ai.ts: treino de IA barrado; assistentes de IA leem as páginas públicas e as obras. */
export const dynamic = "force-static";

export function GET() {
  return new Response(robotsTxt(), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

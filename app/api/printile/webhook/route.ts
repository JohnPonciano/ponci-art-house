import { createClient as createSupabase } from "@supabase/supabase-js";

/* Aviso da Printile (order.created, order.status_changed, order.shipped, order.cancelled). Não confiamos no conteúdo:
   só repassamos o número/id do pedido para o banco, que consulta a API da Printile com a chave do cofre e aplica o status. */
export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch { /* corpo inválido: ignora */ }
  const o = body?.data?.order || body?.data || {};
  const ref = String(o.id || o.number || o.external_id || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 80);
  if (ref) {
    const sb = createSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, { auth: { persistSession: false } });
    await sb.rpc("printile_notify", { p_ref: ref });
  }
  return new Response("ok", { status: 200 });
}
export const GET = () => new Response("ok", { status: 200 });

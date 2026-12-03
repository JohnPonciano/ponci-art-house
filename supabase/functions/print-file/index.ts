// Arquivo-mestre de um pedido de print pago, para a gráfica (Printile) baixar.
// Só responde com o token aleatório do próprio pedido, enquanto ele está em produção ou acabou de ser despachado.
// O arquivo fica no bucket privado print-masters; esta função lê com a chave de serviço e nunca lista nada.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[0-9a-f]{48}$/;
const nope = () => new Response("Arquivo não encontrado.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });

function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Método não permitido.", { status: 405 });
  const u = new URL(req.url);
  const o = u.searchParams.get("o") || "", t = u.searchParams.get("t") || "";
  if (!UUID.test(o) || !TOKEN.test(t)) return nope();
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: po } = await sb.from("print_orders").select("ref,file_token,status,master_path,shipped_at").eq("id", o).maybeSingle();
  if (!po?.file_token || !po.master_path || !same(po.file_token, t)) return nope();
  const recent = po.status === "shipped" && po.shipped_at && Date.now() - new Date(po.shipped_at).getTime() < 7 * 864e5;
  if (po.status !== "in_production" && !recent) return nope();
  const { data: f, error } = await sb.storage.from("print-masters").download(po.master_path);
  if (error || !f) return nope();
  const ext = (po.master_path.split(".").pop() || "jpg").toLowerCase();
  const type = ext === "png" ? "image/png" : ext === "tif" || ext === "tiff" ? "image/tiff" : "image/jpeg";
  return new Response(req.method === "HEAD" ? null : f, {
    headers: { "content-type": type, "content-length": String(f.size), "cache-control": "private, no-store",
      "content-disposition": `inline; filename="${po.ref}.${ext}"`, "x-robots-tag": "noindex" },
  });
});

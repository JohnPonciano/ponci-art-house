// Cotação de frete da sacola do comprador, pelo CEP do cadastro.
//   Quadros (Printile): POST /shipping/quote da própria Printile (o id da cotação vai junto no pedido).
//   Fine art (gráfica sem API): Melhor Envio, do CEP da gráfica, em tubo.
//   Sem chave, sem CEP de origem ou fora do ar: valor de reserva por item.
// Devolve duas opções (Econômico e Expresso) e grava a cotação; o checkout só aceita a cotação gravada aqui.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

type Item = { id: string; group: string; variant_id: string | null; w: number; h: number; value_cents: number; fallback_cents: number };
type Svc = { cents: number; days: number; name: string; quote_id?: string };
type Group = { eco: Svc; fast: Svc; estimate: boolean };

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info", "access-control-allow-methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "content-type": "application/json; charset=utf-8" } });
const UA = "PONCI (ponci.art)";

async function call(url: string, init: RequestInit, ms = 9000): Promise<any> {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ac.signal });
    if (!r.ok) throw new Error(`${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

/** Reserva: o item mais caro inteiro, os demais pela metade (vão juntos na mesma remessa). */
function fallback(items: Item[]): Group {
  const v = items.map((i) => i.fallback_cents).sort((a, b) => b - a);
  const cents = v[0] + v.slice(1).reduce((s, x) => s + Math.round(x / 2), 0);
  return { eco: { cents, days: 10, name: "Correios" }, fast: { cents: Math.round(cents * 1.6), days: 5, name: "Expresso" }, estimate: true };
}
function pick(list: Svc[]): Group | null {
  const ok = list.filter((s) => Number.isFinite(s.cents) && s.cents > 0 && Number.isFinite(s.days));
  if (!ok.length) return null;
  const eco = [...ok].sort((a, b) => a.cents - b.cents || a.days - b.days)[0];
  const fast = [...ok].sort((a, b) => a.days - b.days || a.cents - b.cents)[0];
  return { eco, fast, estimate: false };
}

async function printile(items: Item[], cep: string, key: string | null): Promise<Group> {
  if (!key || items.some((i) => !i.variant_id)) return fallback(items);
  try {
    const counts = new Map<string, number>();
    for (const i of items) counts.set(i.variant_id!, (counts.get(i.variant_id!) || 0) + 1);
    const d = await call("https://printile.me/api/public/v1/shipping/quote", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ cep, items: [...counts].map(([variant_id, quantity]) => ({ variant_id, quantity })) }),
    });
    const g = pick(((d?.quotes as any[]) || []).map((q) => ({ cents: Number(q.price_cents), days: Number(q.deadline_days), name: [q.carrier, q.service].filter(Boolean).join(" "), quote_id: String(q.id || "") || undefined })));
    return g || fallback(items);
  } catch { return fallback(items); }
}

async function melhorEnvio(items: Item[], cep: string, token: string | null, sandbox: boolean, origin: string | null): Promise<Group> {
  if (!token || !origin) return fallback(items);
  try {
    // print enrolado em tubo: comprimento = lado menor + folga; peso pelo papel (~350 g/m²) + tubo
    const products = items.map((i) => ({
      id: i.id, width: 11, height: 11, length: Math.min(100, Math.ceil(Math.min(i.w, i.h) + 8)),
      weight: Math.round((0.3 + (i.w * i.h) / 10000 * 0.35) * 1000) / 1000, insurance_value: Math.round(i.value_cents) / 100, quantity: 1,
    }));
    const base = sandbox ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br";
    const d = await call(`${base}/api/v2/me/shipment/calculate`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${token}`, "user-agent": UA },
      body: JSON.stringify({ from: { postal_code: origin }, to: { postal_code: cep }, products, options: { receipt: false, own_hand: false } }),
    });
    const list = (Array.isArray(d) ? d : []).filter((s: any) => !s.error).map((s: any) => ({
      cents: Math.round(parseFloat(s.custom_price ?? s.price) * 100),
      days: Number(s.custom_delivery_time ?? s.delivery_time) + 4,               // + produção na gráfica
      name: [s.company?.name, s.name].filter(Boolean).join(" "),
    }));
    return pick(list) || fallback(items);
  } catch { return fallback(items); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: u } = await sb.auth.getUser(jwt);
  if (!u?.user) return json({ error: "Entre na sua conta." }, 401);

  const { data: ctx, error } = await sb.rpc("_shipping_context", { p_buyer: u.user.id });
  if (error || !ctx) return json({ error: "Não consegui calcular o frete agora." }, 500);
  if (ctx.error) return json({ error: ctx.error }, 400);
  const items = (ctx.items || []) as Item[];
  if (!items.length) return json({ id: null, options: null });

  const pt = items.filter((i) => i.group === "printile"), gr = items.filter((i) => i.group !== "printile");
  const groups: Record<string, Group> = {};
  const [a, b] = await Promise.all([
    pt.length ? printile(pt, ctx.cep, ctx.printile_key) : null,
    gr.length ? melhorEnvio(gr, ctx.cep, ctx.me_token, !!ctx.me_sandbox, ctx.origin_cep) : null,
  ]);
  if (a) groups.printile = a;
  if (b) groups.grafica = b;

  const build = (k: "eco" | "fast", label: string) => {
    const gs = Object.entries(groups);
    return {
      cents: gs.reduce((s, [, g]) => s + g[k].cents, 0),
      days: Math.max(...gs.map(([, g]) => g[k].days)),
      label: `${label} (${[...new Set(gs.map(([, g]) => g[k].name))].join(" + ")})`,
      estimate: gs.some(([, g]) => g.estimate),
      groups: Object.fromEntries(gs.map(([n, g]) => [n, { cents: g[k].cents, days: g[k].days, service: g[k].name, quote_id: g[k].quote_id ?? null }])),
    };
  };
  const eco = build("eco", "Econômico"), fast = build("fast", "Expresso");
  const options: Record<string, unknown> = { eco };
  if (fast.days < eco.days && fast.cents !== eco.cents) options.fast = fast;

  const { data: q, error: e2 } = await sb.from("shipping_quotes").insert({ buyer_id: u.user.id, cep: ctx.cep, items_hash: ctx.hash, options }).select("id,expires_at").single();
  if (e2 || !q) return json({ error: "Não consegui guardar a cotação do frete." }, 500);
  return json({ id: q.id, cep: ctx.cep, expires_at: q.expires_at, options });
});

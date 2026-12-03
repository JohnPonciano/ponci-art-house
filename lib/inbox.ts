import "server-only";
import { createClient } from "@/lib/supabase/server";

/* Caixa de entrada do admin: tudo que precisa de ação, do mais urgente ao menos. Cada item aponta para onde resolver. */
export type InboxItem = { key: string; level: 1 | 2 | 3; kind: string; title: string; detail: string; at: string; href: string; action: string; test?: boolean };
const one = (x: any) => (Array.isArray(x) ? x[0] : x) ?? null;
const days = (d?: string | null) => (d ? (Date.now() - new Date(d).getTime()) / 864e5 : 0);
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export async function inbox(): Promise<InboxItem[]> {
  const sb = await createClient();
  const [ck, po, od, mr, wk, ed, ar, sr] = await Promise.all([
    sb.from("checkouts").select("id,ref,status,total_cents,created_at,pay_until,mp_error").in("status", ["awaiting_payment", "problem"]).order("created_at"),
    sb.from("print_orders").select("id,ref,status,product_name,size_label,frame_color,supplier_api,supplier_order_id,supplier_req_id,supplier_error,supplier_status,sent_to_supplier_at,printing_at,ready_at,paid_at,delivered_at,payout_at,artist_fee_cents,signed,work:works(title),artist:profiles!print_orders_artist_id_fkey(display_name)")
      .in("status", ["in_production", "shipped", "delivered"]).order("paid_at"),
    sb.from("orders").select("id,ref,stage,amount,paid_at,created_at,payout_at,cancelled_at,work:works(title,artist:profiles!works_artist_id_fkey(display_name))").is("cancelled_at", null).in("stage", [1, 3]).order("created_at"),
    sb.from("member_requests").select("id,ref,kind,details,status,created_at").in("status", ["aberta", "em_andamento"]).order("created_at"),
    sb.from("works").select("id,title,created_at,changes_requested_at,artist:profiles!works_artist_id_fkey(display_name)").eq("status", "review").order("created_at"),
    sb.from("work_edits").select("id,created_at,work:works(title)").eq("status", "pending").order("created_at"),
    sb.from("access_requests").select("id,name,role,created_at,status").order("created_at").limit(200),
    sb.from("print_size_requests").select("id,ref,w_cm,h_cm,created_at,product:print_products(name),work:works(title)").eq("status", "open").order("created_at"),
  ]);
  const out: InboxItem[] = [];
  for (const c of (ck.data as any[]) || []) {
    if (c.status === "problem") out.push({ key: "ck" + c.id, level: 1, kind: "Pagamento", title: `${c.ref} · pagamento com problema`, detail: c.mp_error || "Confira e resolva (devolver ou reativar).", at: c.created_at, href: "/admin/pagamentos", action: "Resolver" });
    else out.push({ key: "ck" + c.id, level: 3, kind: "Pagamento", title: `${c.ref} · aguardando pagamento · ${brl(c.total_cents)}`, detail: `Vence em ${new Date(c.pay_until).toLocaleDateString("pt-BR")}. Se pagou por fora (Pix), marque como pago.`, at: c.created_at, href: "/admin/pagamentos", action: "Abrir" });
  }
  for (const p of (po.data as any[]) || []) {
    const w = one(p.work)?.title || "Obra", what = `${p.product_name} ${p.size_label}${p.frame_color ? ` · moldura ${String(p.frame_color).toLowerCase()}` : ""}`;
    const test = String(p.supplier_order_id || "").startsWith("TESTE-");
    if (p.status === "in_production" && !p.supplier_api) {
      const step = !p.sent_to_supplier_at ? (/sob medida/.test(p.size_label) ? "Mandar para a gráfica" : "Mandar para a WePrint") : !p.printing_at ? "Confirmar que entrou em impressão" : !p.ready_at ? "Confirmar que ficou pronto" : p.signed ? "Aguardando a artista assinar e despachar" : "Registrar o despacho com rastreio";
      out.push({ key: "po" + p.id, level: !p.sent_to_supplier_at || days(p.paid_at) > 7 ? 1 : 2, kind: /sob medida/.test(p.size_label) ? "Sob medida" : "Fine art", title: `${p.ref} · ${w} · ${what}`, detail: `${step}. Pago há ${Math.floor(days(p.paid_at))} dia(s).`, at: p.paid_at, href: "/admin/pedidos-prints", action: "Próxima etapa" });
    } else if (p.status === "in_production" && p.supplier_api === "printile" && (p.supplier_error || (!p.supplier_order_id && !p.supplier_req_id))) {
      out.push({ key: "po" + p.id, level: 1, kind: "Quadro", title: `${p.ref} · ${w} · ${what}`, detail: p.supplier_error || "Não está na Printile ainda.", at: p.paid_at, href: "/admin/pedidos-prints", action: "Enviar" });
    } else if (p.status === "in_production" && test) {
      out.push({ key: "po" + p.id, level: 3, kind: "Teste", title: `${p.ref} · ${w} · ${what}`, detail: "Pedido de conta de teste: avance as etapas para testar o fluxo.", at: p.paid_at, href: "/admin/pedidos-prints", action: "Avançar", test: true });
    } else if (p.status === "shipped" && test) {
      out.push({ key: "po" + p.id, level: 3, kind: "Teste", title: `${p.ref} · ${w} · ${what}`, detail: "Pedido de teste a caminho: marque como entregue.", at: p.paid_at, href: "/admin/pedidos-prints", action: "Avançar", test: true });
    } else if (p.status === "delivered" && !p.payout_at && !test) {
      out.push({ key: "pp" + p.id, level: 2, kind: "Repasse", title: `${p.ref} · repassar ${brl(p.artist_fee_cents)} para ${one(p.artist)?.display_name || "a artista"}`, detail: `Print entregue em ${new Date(p.delivered_at).toLocaleDateString("pt-BR")}.`, at: p.delivered_at, href: "/admin/pedidos-prints", action: "Registrar repasse" });
    }
  }
  for (const o of (od.data as any[]) || []) {
    const w = one(o.work);
    if (o.stage === 1) out.push({ key: "od" + o.id, level: days(o.paid_at || o.created_at) > 5 ? 1 : 2, kind: "Original", title: `${o.ref} · ${w?.title || "Obra"} · pago`, detail: `Aguardando ${one(w?.artist)?.display_name || "a artista"} despachar (há ${Math.floor(days(o.paid_at || o.created_at))} dia(s)).`, at: o.paid_at || o.created_at, href: "/admin/vendas", action: "Acompanhar" });
    else if (o.stage === 3 && !o.payout_at) out.push({ key: "op" + o.id, level: 2, kind: "Repasse", title: `${o.ref} · repassar a venda de ${w?.title || "obra"}`, detail: "Original entregue. Registre o repasse para a artista.", at: o.created_at, href: "/admin/vendas", action: "Registrar repasse" });
  }
  for (const r of (mr.data as any[]) || []) out.push({ key: "mr" + r.id, level: ["problema", "arrependimento"].includes(r.kind) ? 1 : 2, kind: "Suporte", title: `${r.ref} · ${r.kind}`, detail: String(r.details || "").slice(0, 160), at: r.created_at, href: "/admin/solicitacoes", action: "Responder" });
  for (const r of (sr.data as any[]) || []) out.push({ key: "sr" + r.id, level: days(r.created_at) > 2 ? 1 : 2, kind: "Orçamento", title: `${r.ref} · ${one(r.work)?.title || "Obra"} · ${one(r.product)?.name || ""} ${String(r.w_cm).replace(".", ",")} × ${String(r.h_cm).replace(".", ",")} cm`, detail: "Comprador pediu tamanho sob medida. Orce com a gráfica e mande o preço.", at: r.created_at, href: "/admin/pedidos-prints", action: "Orçar" });
  for (const w of (wk.data as any[]) || []) if (!w.changes_requested_at) out.push({ key: "wk" + w.id, level: 2, kind: "Curadoria", title: `${w.title} · ${one(w.artist)?.display_name || ""}`, detail: "Obra nova esperando aprovação.", at: w.created_at, href: "/admin/curadoria", action: "Avaliar" });
  for (const e of (ed.data as any[]) || []) out.push({ key: "ed" + e.id, level: 2, kind: "Edição", title: `${one(e.work)?.title || "Obra"} · pedido de edição`, detail: "A artista pediu para mudar dados da obra publicada.", at: e.created_at, href: "/admin/curadoria", action: "Avaliar" });
  for (const a of ((ar.data as any[]) || []).filter((x) => !x.status || x.status === "pending")) out.push({ key: "ar" + a.id, level: 3, kind: "Entrada", title: `${a.name} quer entrar (${a.role === "artist" ? "artista" : "colecionador"})`, detail: "Pedido de convite.", at: a.created_at, href: "/admin/pedidos", action: "Ver" });
  return out.sort((a, b) => a.level - b.level || (a.at || "").localeCompare(b.at || ""));
}

/** Números do negócio para o topo do CRM. */
export async function kpis() {
  const sb = await createClient();
  const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
  const [ck, po, od, mr] = await Promise.all([
    sb.from("checkouts").select("total_cents,status,paid_at,created_at").gte("created_at", new Date(start.getTime() - 31 * 864e5).toISOString()),
    sb.from("print_orders").select("status,price_cents,artist_fee_cents,payout_at,paid_at,supplier_order_id"),
    sb.from("orders").select("stage,amount,payout_at,cancelled_at,commission_pct"),
    sb.from("member_requests").select("id", { count: "exact", head: true }).in("status", ["aberta", "em_andamento"]),
  ]);
  const cks = (ck.data as any[]) || [], pos = ((po.data as any[]) || []).filter((p) => !String(p.supplier_order_id || "").startsWith("TESTE-")), ods = ((od.data as any[]) || []).filter((o) => !o.cancelled_at);
  const month = cks.filter((c) => c.status === "paid" && c.paid_at && new Date(c.paid_at) >= start);
  return {
    salesMonth: month.reduce((s, c) => s + Number(c.total_cents || 0), 0), ordersMonth: month.length,
    awaiting: cks.filter((c) => c.status === "awaiting_payment").length,
    inProgress: pos.filter((p) => ["in_production", "shipped"].includes(p.status)).length + ods.filter((o) => o.stage === 1 || o.stage === 2).length,
    payoutDue: pos.filter((p) => p.status === "delivered" && !p.payout_at).reduce((s, p) => s + Number(p.artist_fee_cents || 0), 0)
      + ods.filter((o) => o.stage === 3 && !o.payout_at).reduce((s, o) => s + Math.round(Number(o.amount || 0) * 100 * (1 - Number(o.commission_pct ?? 15) / 100)), 0),
    tickets: mr.count || 0,
  };
}

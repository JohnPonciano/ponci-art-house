import { counts } from "@/lib/admin";
import { inbox, kpis } from "@/lib/inbox";
import { InboxBoard } from "@/components/InboxBoard";
import { brlCents } from "@/lib/format";

export const metadata = { title: "Caixa de entrada" };

/** CRM: números do negócio e a caixa de entrada (tudo que precisa de ação). */
export default async function AdminHome() {
  const [c, items, k] = await Promise.all([counts(), inbox(), kpis()]);
  const urg = items.filter((i) => i.level === 1).length;
  const cards: [string, string, string, string?][] = [
    ["Vendas no mês", brlCents(k.salesMonth), `${k.ordersMonth} pedido${k.ordersMonth === 1 ? "" : "s"} pago${k.ordersMonth === 1 ? "" : "s"}`],
    ["Em andamento", String(k.inProgress), "produção, envio e entrega"],
    ["Aguardando pagamento", String(k.awaiting), "pedidos dentro do prazo de 3 dias"],
    ["A repassar", brlCents(k.payoutDue), "para artistas, já entregues"],
    ["Suporte aberto", String(k.tickets), "solicitações sem resposta final"],
    ["Rede", `${c.artists} · ${c.buyers}`, "artistas · colecionadores", ""],
  ];
  return (
    <div className="crm-page">
      <div className="crm-ph"><div><p className="crm-eyebrow">Hoje</p><h1>Caixa de entrada</h1></div>
        <p className="crm-ph-r">{urg ? <><b className="crm-red">{urg} urgente{urg > 1 ? "s" : ""}</b> · </> : null}{items.length} ite{items.length === 1 ? "m" : "ns"} esperando ação</p></div>
      <div className="crm-kpis">{cards.map(([l, v, s]) => <div key={l} className="crm-kpi"><span>{l}</span><b>{v}</b><small>{s}</small></div>)}</div>
      <InboxBoard items={items} />
    </div>
  );
}

import { PageHead, Empty } from "@/components/ui";
import { adminPrintOrders, adminSizeRequests } from "@/lib/prints";
import { AdminSizeRequest } from "@/components/prints/CustomSize";
import { AdminPrintOrder } from "@/components/prints/AdminPrintOrders";
import { PedidosTabs } from "@/components/admin-tabs";

export const metadata = { title: "Pedidos · Prints" };

export default async function PedidosPrints() {
  const [orders, srs] = await Promise.all([adminPrintOrders(), adminSizeRequests()]);
  const live = srs.filter((r) => r.status === "open" || r.status === "quoted"), done = srs.filter((r) => r.status !== "open" && r.status !== "quoted").slice(0, 10);
  const act = orders.filter((o) => o.status === "awaiting_payment" || (o.status === "in_production" && !o.sent_to_supplier_at)).length;
  return (
    <div className="wrap">
      <PageHead title="Pedidos" label="Prints" count={act ? `${act} pedem ação` : `${orders.length} pedidos`}
        intro="Cada print pago vira uma ordem pronta pra mandar à gráfica. Depois é registrar o despacho e o repasse." />
      <PedidosTabs cur="prints" />
      {live.length > 0 && <section className="cs-sec" aria-labelledby="cs-t"><h2 className="lab" id="cs-t">Tamanhos sob medida · {live.length} {live.length === 1 ? "pedido" : "pedidos"}</h2>
        <ol className="ig-list">{live.map((r) => <AdminSizeRequest key={r.id} r={r} />)}</ol></section>}
      {orders.length ? <ol className="ig-list">{orders.map((o) => <AdminPrintOrder key={o.id} o={o} />)}</ol>
        : <div style={{ margin: "24px 0" }}><Empty sm title="Nenhum pedido de print ainda." body="Quando alguém comprar um print, ele aparece aqui com o próximo passo." /></div>}
      {done.length > 0 && <details className="cs-sec"><summary className="lab">Tamanhos sob medida · últimos respondidos</summary>
        <ol className="ig-list">{done.map((r) => <AdminSizeRequest key={r.id} r={r} />)}</ol></details>}
      <div style={{ height: "clamp(72px,10vw,140px)" }} />
    </div>
  );
}

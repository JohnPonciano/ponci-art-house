import { reviewWorks } from "@/lib/admin";
import { pendingWorkEdits } from "@/lib/data";
import { WorkEditRow } from "@/components/admin-edits";
import { PageHead, Empty } from "@/components/ui";
import { WorkReviewRow } from "@/components/admin";

export const metadata = { title: "Curadoria" };

export default async function Curadoria() {
  const [ws, eds] = await Promise.all([reviewWorks(), pendingWorkEdits()]);
  return (
    <div className="wrap">
      <PageHead title="Obras" label="Curadoria" intro="Obras enviadas pelas artistas. Aprovadas, entram na vitrine fechada da rede; recusadas, são apagadas." count={`${ws.length} em análise${eds.length ? ` · ${eds.length} edição(ões)` : ""}`} />
      <div style={{ margin: "clamp(24px,3vw,40px) 0 clamp(72px,10vw,140px)" }}>
        {eds.length > 0 && <section className="pa-sec" aria-labelledby="ed-t" style={{ marginBottom: 32 }}>
          <div className="ig-head"><h2 className="lab" id="ed-t">Pedidos de edição de obras publicadas</h2></div>
          <p className="hint" style={{ margin: "0 0 12px" }}>A obra continua na galeria como está até você aprovar. Aprovada, a mudança entra na hora.</p>
          <ol className="ig-list">{eds.map((e) => <WorkEditRow key={e.id} e={e} />)}</ol>
        </section>}
        {ws.length ? <div className="ledger">{ws.map((w) => <WorkReviewRow key={w.id} w={w} />)}</div> : <Empty sm title="Nenhuma obra em curadoria." />}
      </div>
    </div>
  );
}

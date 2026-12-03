import Link from "next/link";
import { counts } from "@/lib/admin";
import { inbox } from "@/lib/inbox";
import { PageHead, Empty } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { dateBR, pad } from "@/lib/format";

export const metadata = { title: "Caixa de entrada" };
const LEVEL = { 1: ["Urgente", "t-declined"], 2: ["Hoje", "t-open"], 3: ["Acompanhar", "t-closed"] } as const;

/** Caixa de entrada: tudo que precisa de você, do mais urgente ao menos, com o lugar de resolver. */
export default async function AdminHome() {
  const [c, items] = await Promise.all([counts(), inbox()]);
  const urg = items.filter((i) => i.level === 1).length, today = items.filter((i) => i.level === 2).length;
  return (
    <div className="wrap">
      <PageHead title="Caixa de entrada" label="Painel admin" intro={items.length ? <><em>{urg ? `${urg} urgente${urg > 1 ? "s" : ""}` : "Nada urgente"}</em>{today ? `, ${today} para hoje` : ""}. Cada item leva direto para onde resolver.</> : "Tudo em dia. Nada esperando por você."}
        count={<>{c.artists} artistas · {c.buyers} colecionadores<br />{c.published} obras publicadas</>} />
      <div className="stats" style={{ ["--n" as any]: 4 }}>
        <div><span className="lab">Urgente</span><b className={urg ? "ok-c" : ""}>{pad(urg)}</b></div>
        <div><span className="lab">Para hoje</span><b>{pad(today)}</b></div>
        <Link href="/admin/curadoria"><span className="lab">Em curadoria</span><b>{pad(c.review)}</b></Link>
        <Link href="/admin/pedidos"><span className="lab">Pedidos de convite</span><b>{pad(c.reqs)}</b></Link>
      </div>
      <section className="sub-sec" aria-label="Itens">
        {items.length ? <ol className="ig-list inbox">{items.map((i) => (
          <li key={i.key} className={"ig-item inbox-i l" + i.level}>
            <p className="ig-meta"><span className={"tag " + LEVEL[i.level][1]}>{LEVEL[i.level][0]}</span><span className="lab">{i.kind}</span><b>{i.title}</b>{i.at && <span>{dateBR(i.at)}</span>}</p>
            <p className="hint">{i.detail}</p>
            <Link className="btn sm ghost" href={i.href}>{i.action} <Icon n="right" /></Link>
          </li>))}</ol>
          : <Empty sm title="Nada esperando por você." body="Pagamentos, fine art, quadros com problema, suporte, curadoria e repasses aparecem aqui quando precisarem de ação." />}
      </section>
    </div>
  );
}

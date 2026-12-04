import Link from "next/link";
import { PageHead, Empty } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { shopeeAdmin, type ShopeeStatus } from "@/lib/shopee";
import { ShopeeFees, ShopeeToggle } from "@/components/admin-shopee";
import { dateBR } from "@/lib/format";

export const metadata = { title: "Shopee" };
const ST: Record<ShopeeStatus, [string, string]> = {
  queued: ["Na fila para publicar", "t-rev"], live: ["No ar", "t-pub"], paused: ["Pausado", "t-closed"], error: ["Com erro", "t-declined"], removed: ["Fora", "t-closed"],
};
const thumb = (p: string | null) => (p ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/works/${p.replace(/\.jpg$/, "-t.jpg")}` : null);

export default async function Shopee() {
  const d = await shopeeAdmin();
  if (!d.ready || !d.settings) return (
    <div className="wrap"><PageHead title="Shopee" label="Marketplace" intro="A integração com a Shopee ainda não foi ativada no banco." count="" />
      <div style={{ margin: "32px 0 120px" }}><Empty sm title="Falta rodar a migração da Shopee." /></div></div>);
  const s = d.settings;
  const on = d.rows.filter((r) => r.listing && ["queued", "live"].includes(r.listing.status));
  return (
    <div className="wrap">
      <PageHead title="Shopee" label="Quadros da Printile no marketplace" count={`${on.length} ${on.length === 1 ? "obra escolhida" : "obras escolhidas"}`}
        intro="Você escolhe aqui quais obras vão para a Shopee. Só quadros e pôsteres (Printile). Na Shopee cada tamanho tem o próprio preço, calculado para sobrar a margem mínima depois da taxa dela. Venda na Shopee vira pedido na Printile com a etiqueta da Shopee, sem ninguém digitar nada." />

      <section className="pa-sec" aria-labelledby="sp-c">
        <div className="ig-head"><h2 className="lab" id="sp-c">Conexão com a loja</h2></div>
        {s.connected_at ? <p><span className="tag t-pub">Conectada</span> {s.shop_name} · desde {dateBR(s.connected_at)}</p> : <>
          <p className="sale-alert"><Icon n="info" />A loja ainda não está conectada. Dá para ir escolhendo as obras: elas ficam na fila e sobem quando a conexão estiver pronta.</p>
          <ol className="sp-steps">
            <li>Crie a loja de vendedor em <b>seller.shopee.com.br</b> (com CNPJ fica mais simples para nota fiscal e para aprovar o app).</li>
            <li>Crie a conta de desenvolvedor em <b>open.shopee.com</b> e um app do tipo <b>Seller In House System</b> (para a própria loja).</li>
            <li>Quando a Shopee aprovar, o app mostra o <b>Partner ID</b> e a <b>Partner Key</b>. Me avise: a conexão entra nesta tela e a chave vai para o cofre do banco, como a da Printile.</li>
            <li>Pergunte à Printile qual transportadora usar para etiquetas da Shopee (eles aceitam etiqueta de marketplace no modo “etiqueta própria”).</li>
          </ol></>}
        {s.last_error && <p className="err">{s.last_error}</p>}
      </section>

      <section className="pa-sec" aria-labelledby="sp-f">
        <div className="ig-head"><h2 className="lab" id="sp-f">Taxas da Shopee</h2></div>
        <p className="hint" style={{ margin: "0 0 12px" }}>A Shopee cobra por faixa de preço. Com essas faixas e a margem mínima, cada tamanho ganha o menor preço (terminado em ,90) que deixa essa margem livre para a PONCI, já tirando custo, artista, imposto e reserva de reimpressão ({String(s.reserve_pct).replace(".", ",")}%). Nunca fica abaixo do preço do site. Confira as faixas do seu plano no painel da Shopee.</p>
        <ShopeeFees tiers={s.fee_tiers} margin={s.min_margin_pct} />
      </section>

      <section className="pa-sec" aria-labelledby="sp-o">
        <div className="ig-head"><h2 className="lab" id="sp-o">Obras com quadro à venda</h2></div>
        {d.rows.length ? <ol className="ig-list">{d.rows.map((r) => { const l = r.listing; const active = !!l && ["queued", "live"].includes(l.status); return (
          <li key={r.work_id} className="ig-item sp-item">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {thumb(r.image_path) ? <img className="sp-thumb" src={thumb(r.image_path)!} alt="" /> : <span className="sp-thumb" />}
            <div className="sp-main">
              <p className="ig-meta">{l && l.status !== "removed" ? <span className={"tag " + ST[l.status][1]}>{ST[l.status][0]}</span> : null}{r.hidden && <span className="tag t-closed">Oculta</span>}
                <b>{r.title}</b><span>{r.artist}</span><Link className="linkbtn" href={`/colecionador/obras/${r.slug}`}>Ver obra</Link></p>
              {l?.error && l.status !== "removed" && <p className="hint">{l.error}</p>}
              {active && l?.note && <p className="hint">Combinado: {l.note} · {dateBR(l.enabled_at)}</p>}
              <ShopeeToggle work={r.work_id} on={active} note={l?.note || ""} />
            </div>
          </li>); })}</ol> : <Empty sm title="Nenhuma obra com quadro à venda." body="Quando uma artista liberar quadros de uma obra aprovada, ela aparece aqui para você escolher." />}
      </section>
    </div>
  );
}

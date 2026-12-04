"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "./Toast";
import { Icon } from "./Icon";
import { brlCents } from "@/lib/format";
import * as A from "@/app/shopee-actions";

/** Liga/desliga a obra na Shopee, com a prévia do anúncio (variações, preço do site e o que sobra para a PONCI). */
export function ShopeeToggle({ work, on, note }: { work: string; on: boolean; note: string }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [pv, setPv] = useState<A.ShopeePreview | null>(null); const [open, setOpen] = useState(false); const [n, setN] = useState(note);
  const load = () => { setOpen(!open); if (!pv) start(async () => { const r = await A.shopeePreview(work); if (r.ok) setPv(r.data!); else toast(r.error!); }); };
  const set = (v: boolean) => start(async () => { const r = await A.shopeeSet(work, v, n); toast(r.ok ? (v ? "Obra marcada para a Shopee." : "Obra tirada da Shopee.") : r.error!); if (r.ok) router.refresh(); });
  return (
    <div className="sp-box">
      <span className="pa-acts">
        {on ? <button type="button" className="btn sm ghost" disabled={pending} onClick={() => set(false)}>Tirar da Shopee</button>
          : <button type="button" className="btn sm" disabled={pending} onClick={() => (pv?.ready === false ? toast(pv.reason!) : set(true))}>Vender na Shopee <Icon n="check" /></button>}
        <button type="button" className="linkbtn" onClick={load}>{open ? "Fechar prévia" : "Ver anúncio"}</button>
      </span>
      {!on && <input className="sp-note" value={n} onChange={(e) => setN(e.target.value)} maxLength={300} placeholder="Como combinou com a artista (opcional, fica no histórico)" />}
      {open && (pv ? <div className="sp-pv">
        {!pv.ready ? <p className="err">{pv.reason}</p> : <>
          <p className="lab">Título</p><p><b>{pv.title}</b></p>
          <details><summary className="linkbtn">Descrição</summary><p className="sp-desc">{pv.description}</p></details>
          <div className="pa-table"><table className="sp-t"><thead><tr><th>Tamanho</th><th>Acabamento</th><th>No site</th><th>Na Shopee</th><th>Shopee fica</th><th>Artista</th><th>PONCI livre</th><th /></tr></thead>
            <tbody>{pv.models.map((m) => (
              <tr key={m.sku}><td>{m.size}</td><td>{m.finish}</td><td>{brlCents(m.site_price_cents)}</td>
                <td><b>{brlCents(m.price_cents)}</b>{m.price_cents > m.site_price_cents && <span className="hint"> +{Math.round((m.price_cents / m.site_price_cents - 1) * 100)}%</span>}</td>
                <td>{brlCents(m.shopee_fee_cents)}</td><td>{brlCents(m.artist_cents)}</td>
                <td className={m.margin_pct < pv.min_margin_pct ? "err" : ""}>{brlCents(m.ponci_cents)} <span className="hint">({String(m.margin_pct).replace(".", ",")}%)</span></td>
                <td>{m.printile ? "" : <span className="hint" title="Sem variante na Printile">sem Printile</span>}</td></tr>))}</tbody></table></div>
          <p className="hint">Cada tamanho tem o menor preço que deixa {String(pv.min_margin_pct).replace(".", ",")}% livres para a PONCI depois da taxa da Shopee, do custo, do imposto e da reserva. A artista recebe igual ao site. O frete quem paga é o comprador, na Shopee.</p>
        </>}
      </div> : <p className="hint">Montando a prévia…</p>)}
    </div>
  );
}

/** Faixas de taxa da Shopee e margem mínima livre da PONCI. */
export function ShopeeFees({ tiers, margin }: { tiers: A.ShopeeTier[]; margin: number }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const br = (n: number) => String(n).replace(".", ",");
  const num = (v: string) => Number(v.replace(/\./g, "").replace(",", "."));
  const [rows, setRows] = useState(tiers.map((t) => ({ upto: t.upto == null ? "" : br(t.upto / 100), pct: br(t.pct), fixed: (t.fixed / 100).toFixed(2).replace(".", ",") })));
  const [m, setM] = useState(br(margin));
  const upd = (i: number, k: "upto" | "pct" | "fixed", v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = () => start(async () => {
    const t = rows.map((r, i) => ({ upto: i === rows.length - 1 ? null : Math.round(num(r.upto) * 100), pct: num(r.pct), fixed: Math.round(num(r.fixed) * 100) }));
    const r = await A.shopeeFees(t, num(m)); toast(r.ok ? "Taxas salvas." : r.error!); if (r.ok) router.refresh();
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="pa-table"><table className="sp-t"><thead><tr><th>Preço até</th><th>Comissão (%)</th><th>Taxa fixa (R$)</th><th /></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}>
            <td>{i === rows.length - 1 ? <span className="hint">acima disso</span> : <input className="sp-num" inputMode="decimal" value={r.upto} onChange={(e) => upd(i, "upto", e.target.value)} aria-label="Preço até (R$)" />}</td>
            <td><input className="sp-num" inputMode="decimal" value={r.pct} onChange={(e) => upd(i, "pct", e.target.value)} aria-label="Comissão (%)" /></td>
            <td><input className="sp-num" inputMode="decimal" value={r.fixed} onChange={(e) => upd(i, "fixed", e.target.value)} aria-label="Taxa fixa (R$)" /></td>
            <td>{rows.length > 1 && <button type="button" className="linkbtn" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Tirar</button>}</td>
          </tr>))}</tbody></table></div>
      <div className="pa-acts" style={{ marginTop: 12 }}>
        <button type="button" className="linkbtn" onClick={() => setRows([...rows.slice(0, -1), { upto: "", pct: "", fixed: "" }, rows[rows.length - 1]])}>Adicionar faixa</button>
        <label className="field" style={{ maxWidth: 180 }}><span className="lab">Margem livre mínima (%)</span><input inputMode="decimal" value={m} onChange={(e) => setM(e.target.value)} /></label>
        <button className="btn sm ghost" disabled={pending}>Salvar taxas</button>
      </div>
    </form>
  );
}

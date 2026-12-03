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
          <div className="pa-table"><table className="sp-t"><thead><tr><th>Tamanho</th><th>Acabamento</th><th>Preço</th><th>Shopee fica</th><th>Artista</th><th>PONCI</th><th /></tr></thead>
            <tbody>{pv.models.map((m) => (
              <tr key={m.sku}><td>{m.size}</td><td>{m.finish}</td><td>{brlCents(m.price_cents)}</td><td>{brlCents(m.shopee_fee_cents)}</td><td>{brlCents(m.artist_cents)}</td>
                <td className={m.ponci_cents < 0 ? "err" : ""}>{brlCents(m.ponci_cents)}</td><td>{m.printile ? "" : <span className="hint" title="Sem variante na Printile">sem Printile</span>}</td></tr>))}</tbody></table></div>
          <p className="hint">Mesmo preço do site. A taxa da Shopee ({String(pv.fee_pct).replace(".", ",")}% + {brlCents(pv.fee_fixed_cents)} por item) sai da parte da PONCI; a artista recebe igual. O frete quem paga é o comprador, na Shopee.</p>
        </>}
      </div> : <p className="hint">Montando a prévia…</p>)}
    </div>
  );
}

/** Taxas da Shopee usadas na conta de margem. */
export function ShopeeFees({ pct, fixed }: { pct: number; fixed: number }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [p, setP] = useState(String(pct).replace(".", ",")); const [f, setF] = useState((fixed / 100).toFixed(2).replace(".", ","));
  const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
  return (
    <form className="pa-acts" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await A.shopeeFees(num(p), Math.round(num(f) * 100)); toast(r.ok ? "Taxas salvas." : r.error!); if (r.ok) router.refresh(); }); }}>
      <label className="field" style={{ maxWidth: 160 }}><span className="lab">Comissão + transação (%)</span><input inputMode="decimal" value={p} onChange={(e) => setP(e.target.value)} /></label>
      <label className="field" style={{ maxWidth: 160 }}><span className="lab">Taxa fixa por item (R$)</span><input inputMode="decimal" value={f} onChange={(e) => setF(e.target.value)} /></label>
      <button className="btn sm ghost" disabled={pending}>Salvar taxas</button>
    </form>
  );
}

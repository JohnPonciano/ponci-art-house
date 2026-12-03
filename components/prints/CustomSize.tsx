"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/Toast";
import { Icon } from "@/components/Icon";
import { brlCents, cm, dateBR, frameHex } from "@/lib/format";
import * as S from "@/app/shop-actions";
import type { CustomInfo, SizeRequest } from "@/lib/prints";

const fmt = (n: number) => cm(Math.round(n * 10) / 10);

/** "Quer outro tamanho?": o comprador escolhe o acabamento e a largura; a altura segue a proporção da obra. A PONCI orça. */
export function CustomSizeForm({ info, workId }: { info: CustomInfo; workId: string }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [pid, setPid] = useState(info.products[0].id);
  const p = info.products.find((x) => x.id === pid) || info.products[0];
  const [w, setW] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState("");
  const ratio = info.h / info.w;
  const maxW = info.w >= info.h ? p.max_long : p.max_short;
  const wn = Number(w.replace(",", "."));
  const h = wn > 0 ? Math.round(wn * ratio * 10) / 10 : 0;
  const err = !wn ? "" : wn < 10 || h < 10 ? "O menor lado precisa ter pelo menos 10 cm." : wn > maxW || h > 150 ? `Neste acabamento, o arquivo aguenta até ${fmt(maxW)} × ${fmt(maxW * ratio)} cm.` : "";
  const col = p.colors.length ? (color && p.colors.includes(color) ? color : p.colors[0]) : null;

  if (sent) return (
    <div className="cs cs-done"><Icon n="check" /><p><b>Pedido {sent} enviado.</b> A gente confere com a gráfica e manda o preço em até 2 dias úteis, em <Link href="/colecionador/aquisicoes#tamanhos">Meus pedidos</Link>.</p></div>);
  if (!open) return <button type="button" className="linkbtn cs-open" onClick={() => setOpen(true)}>Quer outro tamanho? Peça uma medida sob medida <Icon n="right" /></button>;
  return (
    <form className="cs" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await S.requestPrintSize(workId, p.id, wn, col, note);
      if (!r.ok) { toast(r.error!); return; }
      setSent(r.data as string); router.refresh();
    }); }}>
      <p className="cs-t"><b>Tamanho sob medida</b>Na proporção da obra, para não cortar nada. A PONCI orça com a gráfica e você decide se compra. Por ser feito sob medida, exige mais atenção e leva alguns dias a mais para ficar pronto.</p>
      <div className="obp-chips" role="radiogroup" aria-label="Acabamento">{info.products.map((x) => (
        <button key={x.id} type="button" role="radio" aria-checked={x.id === p.id} onClick={() => setPid(x.id)}>{x.kind === "quadro" ? x.name : `Fine art · ${x.name}`}</button>))}</div>
      <div className="cs-dim">
        <label className="field"><span className="lab">Largura (cm)</span>
          <input inputMode="decimal" value={w} onChange={(e) => setW(e.target.value.replace(/[^\d,.]/g, "").slice(0, 5))} placeholder="Ex.: 45" required /></label>
        <span className="cs-x">×</span>
        <div className="field"><span className="lab">Altura (cm)</span><output className="cs-h">{h ? fmt(h) : "—"}</output></div>
      </div>
      <p className={"hint" + (err ? " cs-err" : "")}>{err || `Até ${fmt(maxW)} × ${fmt(maxW * ratio)} cm neste acabamento.`}</p>
      {p.colors.length > 0 && <div className="obp-group"><p className="lab">Cor da moldura · <span style={{ textTransform: "none" }}>{col}</span></p>
        <div className="obp-colors" role="radiogroup" aria-label="Cor da moldura">{p.colors.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={c === col} aria-label={c} title={c} onClick={() => setColor(c)} style={{ ["--sw" as any]: frameHex(c) }} />))}</div></div>}
      <label className="field"><span className="lab">Recado (opcional)</span>
        <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} placeholder="Ex.: é para um nicho de 50 cm" /></label>
      <div className="pr-acts">
        <button className="btn sm" type="submit" disabled={pending || !wn || !!err}>{pending ? "Enviando…" : <>Pedir orçamento <Icon n="right" /></>}</button>
        <button type="button" className="linkbtn" onClick={() => setOpen(false)}>Fechar</button>
      </div>
    </form>
  );
}

const ST: Record<SizeRequest["status"], [string, string]> = {
  open: ["Orçando", "t-rev"], quoted: ["Orçamento pronto", "t-pub"], accepted: ["Comprado", "t-pub"], declined: ["Não deu", "t-declined"], cancelled: ["Cancelado", "t-closed"],
};
const label = (r: SizeRequest) => `${r.product?.kind === "quadro" ? r.product?.name : `Fine art · ${r.product?.name}`} · ${fmt(r.w_cm)} × ${fmt(r.h_cm)} cm${r.frame_color ? ` · moldura ${r.frame_color.toLowerCase()}` : ""}`;

/** Pedido de tamanho, do lado do comprador: aguardando, orçado (aceitar e pagar), recusado. */
export function SizeRequestCard({ r }: { r: SizeRequest }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition(); const [step, setStep] = useState("");
  const expired = r.status === "quoted" && !!r.quote_until && new Date(r.quote_until) < new Date();
  const st = expired ? (["Orçamento vencido", "t-closed"] as [string, string]) : ST[r.status];
  const accept = () => start(async () => {
    setStep("Criando seu pedido…");
    const x = await S.acceptPrintSize(r.id);
    if (!x.ok) { setStep(""); toast(x.error!); router.refresh(); return; }
    const { id, ref, mp } = x.data!;
    if (!mp) { router.push(`/colecionador/pedido/${ref}`); return; }
    setStep("Abrindo o pagamento seguro do Mercado Pago…");
    for (let i = 0; i < 25; i++) {
      await new Promise((ok) => setTimeout(ok, 1200));
      const s = await S.checkoutStatus(id);
      if (s.ok && s.data.pay_link) { window.location.href = s.data.pay_link; return; }
      if (s.ok && s.data.pay_error) break;
    }
    router.push(`/colecionador/pedido/${ref}`);
  });
  return (
    <article className="po cs-card">
      <div className="po-top">
        <div>
          <p className="po-tags"><span className="tag t-print">Sob medida</span><span className={"tag " + st[1]}>{st[0]}</span></p>
          <b className="po-t">{r.work?.slug ? <Link href={`/colecionador/obras/${r.work.slug}`}>{r.work.title}</Link> : r.work?.title || "Obra"}</b>
          <span className="po-m">{r.work?.artist?.display_name ? `${r.work.artist.display_name} · ` : ""}{label(r)}</span>
          <span className="po-m">{r.ref} · pedido em {dateBR(r.created_at)}{r.note ? ` · “${r.note}”` : ""}</span>
        </div>
        {r.price_cents != null && <div className="price" style={{ textAlign: "right" }}>{brlCents(r.price_cents)}<small>frete grátis</small></div>}
      </div>
      <div className="po-acts">
        {r.status === "open" && <span className="hint">Estamos conferindo com a gráfica. O preço chega aqui em até 2 dias úteis.</span>}
        {r.status === "quoted" && !expired && <>
          <span className="hint">{r.admin_note ? `${r.admin_note} · ` : ""}Válido até {dateBR(r.quote_until!)}. Produzido sob demanda depois do pagamento.</span>
          <button type="button" className="btn sm" disabled={pending} onClick={accept}>{step || <>Comprar por {brlCents(r.price_cents!)} <Icon n="right" /></>}</button></>}
        {expired && <span className="hint">O prazo do orçamento passou. Peça de novo na página da obra que a gente refaz.</span>}
        {r.status === "declined" && <span className="hint">{r.admin_note || "Não conseguimos produzir esse tamanho."}</span>}
        {r.status === "accepted" && r.checkout && <Link className="linkbtn" href={`/colecionador/pedido/${r.checkout.ref}`}>Ver o pedido {r.checkout.ref} <Icon n="right" /></Link>}
        {(r.status === "open" || (r.status === "quoted" && !expired)) && <button type="button" className="linkbtn" disabled={pending}
          onClick={() => start(async () => { const x = await S.cancelPrintSize(r.id); toast(x.ok ? "Pedido cancelado." : x.error!); router.refresh(); })}>Cancelar</button>}
      </div>
    </article>
  );
}

/** CRM: orçar ou recusar. O preço final sai das mesmas regras dos prints (comissão, taxa e imposto por cima). */
export function AdminSizeRequest({ r }: { r: SizeRequest }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [cost, setCost] = useState(r.cost_cents != null ? String(r.cost_cents / 100) : "");
  const [ship, setShip] = useState(r.shipping_cents != null ? String(r.shipping_cents / 100) : "");
  const [fee, setFee] = useState(String((r.artist_fee_cents ?? r.suggested_fee_cents) / 100));
  const [note, setNote] = useState(r.admin_note || "");
  const [no, setNo] = useState(false);
  const c = (s: string) => Math.round(Number(s.replace(",", ".")) * 100) || 0;
  const live = r.status === "open" || r.status === "quoted";
  const st = r.status === "quoted" && r.quote_until && new Date(r.quote_until) < new Date() ? (["Orçamento vencido", "t-closed"] as [string, string]) : ST[r.status];
  return (
    <li className="ig-item cs-adm">
      <div className="po-top">
        <div>
          <p className="po-tags"><span className="tag t-print">Sob medida</span><span className={"tag " + st[1]}>{st[0]}</span></p>
          <b className="po-t">{r.ref} · {r.work?.title || "Obra"}{r.work?.artist ? ` · ${r.work.artist.display_name}` : ""}</b>
          <span className="po-m">{label(r)}</span>
          <span className="po-m">Pedido em {dateBR(r.created_at)}{r.note ? ` · recado: “${r.note}”` : ""}</span>
        </div>
        {r.price_cents != null && <div className="price" style={{ textAlign: "right" }}>{brlCents(r.price_cents)}<small>preço ao comprador</small></div>}
      </div>
      {live && !no && <form className="cs-q" onSubmit={(e) => { e.preventDefault(); start(async () => {
        const x = await S.adminQuotePrintSize(r.id, c(cost), c(ship), c(fee), note);
        toast(x.ok ? `Orçamento enviado: ${brlCents(x.data as number)}.` : x.error!); if (x.ok) router.refresh();
      }); }}>
        <label className="field"><span className="lab">Custo da gráfica (R$)</span><input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} required /></label>
        <label className="field"><span className="lab">Frete (R$)</span><input inputMode="decimal" value={ship} onChange={(e) => setShip(e.target.value)} placeholder="0 se incluso" required /></label>
        <label className="field"><span className="lab">Artista recebe (R$)</span><input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} required /></label>
        <label className="field cs-note"><span className="lab">Nota ao comprador</span><input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="Ex.: Papel Canson, prazo 10 dias" /></label>
        <div className="pr-acts">
          <button className="btn sm" type="submit" disabled={pending || !c(cost)}>{r.status === "quoted" ? "Refazer orçamento" : "Enviar orçamento"} <Icon n="right" /></button>
          <button type="button" className="linkbtn" onClick={() => setNo(true)}>Não dá para fazer</button>
        </div>
        <p className="hint">Sugestão para a artista: {brlCents(r.suggested_fee_cents)}. Comissão, taxa de pagamento e imposto entram por cima, como nos outros prints. Vale 7 dias.</p>
      </form>}
      {live && no && <form className="cs-q" onSubmit={(e) => { e.preventDefault(); start(async () => {
        const x = await S.adminDeclinePrintSize(r.id, note); toast(x.ok ? "Comprador avisado." : x.error!); if (x.ok) router.refresh();
      }); }}>
        <label className="field cs-note"><span className="lab">Por que não dá (o comprador vê)</span><input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} required /></label>
        <div className="pr-acts"><button className="btn sm ocre" type="submit" disabled={pending || note.trim().length < 5}>Recusar</button><button type="button" className="linkbtn" onClick={() => setNo(false)}>Voltar</button></div>
      </form>}
      {r.status === "accepted" && <p className="hint">Comprado{r.checkout ? ` no pedido ${r.checkout.ref}` : ""}. A produção aparece nos pedidos de print abaixo, para acompanhar à mão.</p>}
      {r.status === "declined" && r.admin_note && <p className="hint">Recusado: {r.admin_note}</p>}
    </li>
  );
}

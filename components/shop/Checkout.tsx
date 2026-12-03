"use client";
import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/Toast";
import { Icon } from "@/components/Icon";
import { brlCents } from "@/lib/format";
import * as S from "@/app/shop-actions";
import type { CartItem } from "@/lib/shop";

const img = (p: string | null) => (p ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/works/${p.replace(/\.jpg$/, /\/(diario|obras-gen)\//.test(p) ? "-t.jpg" : ".jpg")}` : null);

/** Sacola + checkout numa página só: itens, entrega, pagamento e total. */
export function Checkout({ items, shipTo, ready, mp }: { items: CartItem[]; shipTo: string | null; ready: boolean; mp: boolean }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition(); const [step, setStep] = useState("");
  const sub = items.filter((i) => i.available).reduce((s, i) => s + i.price_cents, 0);
  const blocked = items.some((i) => !i.available);
  const hasOriginal = items.some((i) => i.kind === "original");
  const hasPrint = items.some((i) => i.kind === "print" && i.available);
  // frete pelo CEP: só prints (o original já tem o envio no preço)
  const [quote, setQuote] = useState<S.ShipQuote | null>(null); const [qErr, setQErr] = useState(""); const [qBusy, setQBusy] = useState(false);
  const [opt, setOpt] = useState("eco");
  const sig = items.map((i) => i.id + i.available).join(",") + (shipTo || "");
  const requote = useCallback(async () => {
    if (!hasPrint || !shipTo) { setQuote(null); return; }
    setQBusy(true); setQErr("");
    const r = await S.shippingQuote();
    setQBusy(false);
    if (r.ok) { setQuote(r.data!); if (!r.data!.options?.[opt]) setOpt("eco"); } else { setQuote(null); setQErr(r.error!); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  useEffect(() => { requote(); }, [requote]);
  // cotação vale ~25 min: refaz sozinha antes de vencer
  useEffect(() => {
    if (!quote?.expires_at) return;
    const t = setTimeout(requote, Math.max(10_000, new Date(quote.expires_at).getTime() - Date.now() - 60_000));
    return () => clearTimeout(t);
  }, [quote, requote]);
  const chosen = quote?.options?.[opt] ?? quote?.options?.eco ?? null;
  const ship = hasPrint ? chosen?.cents ?? null : 0;
  const total = sub + (ship || 0);
  const shipReady = !hasPrint || (!!quote?.id && !!chosen);
  const remove = (id: string) => start(async () => { const r = await S.cartRemove(id); if (!r.ok) toast(r.error!); router.refresh(); });
  const finish = () => start(async () => {
    setStep("Criando seu pedido…");
    const r = await S.checkoutCreate(hasPrint && quote?.id ? { id: quote.id, opt } : null);
    if (!r.ok) { setStep(""); toast(r.error!); if (/frete/i.test(r.error!)) requote(); router.refresh(); return; }
    const { id, ref, mp } = r.data!;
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

  if (!items.length) return (
    <div className="ck-empty"><p className="lab">Sua sacola está vazia</p><h2>Que tal começar pelo <em>acervo?</em></h2>
      <Link className="btn" href="/colecionador">Ver obras <Icon n="right" /></Link></div>);

  return (
    <div className="ck">
      <section className="ck-items" aria-label="Itens">
        <ul>{items.map((i) => (
          <li key={i.id} className={i.available ? "" : "off"}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <Link href={`/colecionador/obras/${i.slug}`} className="ck-img">{img(i.image_path) ? <img src={img(i.image_path)!} alt="" /> : null}</Link>
            <div className="ck-info">
              <span className={"tag " + (i.kind === "original" ? "t-orig" : "t-print")}>{i.kind === "original" ? "Original" : "Print"}</span>
              <Link href={`/colecionador/obras/${i.slug}`}><b>{i.title}</b></Link>
              <span>{i.artist_name}</span><span className="ck-label">{i.label}</span>
              {i.note && <span className={i.available ? "hint" : "err"}>{i.note}</span>}
              <button type="button" className="linkbtn" disabled={pending} onClick={() => remove(i.id)}>Remover</button>
            </div>
            <b className="ck-price">{i.available ? brlCents(i.price_cents) : "Indisponível"}</b>
          </li>))}</ul>
      </section>

      <aside className="ck-sum" aria-label="Resumo">
        <p className="lab">Resumo do pedido</p>
        <dl>
          <dt>Subtotal ({items.filter((i) => i.available).length} {items.length === 1 ? "item" : "itens"})</dt><dd>{brlCents(sub)}</dd>
          <dt>Frete</dt><dd className={ship === 0 ? "ok-c" : ""}>{ship === 0 ? "Grátis" : ship == null ? (qBusy ? "Calculando…" : "—") : brlCents(ship)}</dd>
          <dt className="ck-total">Total</dt><dd className="ck-total">{brlCents(total)}</dd>
        </dl>
        <div className="ck-block"><p className="lab">Entrega</p>
          {shipTo ? <p>{shipTo}</p> : <p className="err">Falta o endereço de entrega.</p>}
          {hasPrint && shipTo && <div className="ck-ship" aria-live="polite">
            {qBusy && !quote ? <p className="hint">Calculando o frete para o seu CEP…</p>
              : qErr ? <p className="err">{qErr} <button type="button" className="linkbtn" onClick={requote}>Tentar de novo</button></p>
              : quote?.options ? Object.entries(quote.options).map(([k, o]) => (
                <label key={k} className={"ck-opt" + (opt === k ? " on" : "")}>
                  <input type="radio" name="frete" value={k} checked={opt === k} onChange={() => setOpt(k)} />
                  <span><b>{o.label}</b><small>chega em até {o.days} dias úteis{o.estimate ? " · valor estimado" : ""}</small></span>
                  <b>{brlCents(o.cents)}</b>
                </label>)) : null}
            {hasOriginal && <p className="hint">Obra original: frete já incluso no preço.</p>}
          </div>}
          <Link className="linkbtn" href="/conta#identificacao">{shipTo ? "Alterar endereço" : "Completar cadastro"}</Link></div>
        <div className="ck-block"><p className="lab">Pagamento</p>
          <p>{mp ? "Pix ou cartão em até 12x, no ambiente seguro do Mercado Pago." : "Depois de finalizar, as instruções de pagamento chegam no seu e-mail."}</p></div>
        {hasOriginal && <p className="hint">Obra original fica guardada pra você por 3 dias até o pagamento. Pagou, o contrato de compra já está assinado e a artista prepara o envio.</p>}
        {blocked && <p className="err">Tire da sacola os itens indisponíveis para continuar.</p>}
        <button type="button" className="btn ck-go" disabled={pending || blocked || !shipTo || !ready || !sub || !shipReady || qBusy} onClick={finish}>
          {pending ? step || "Um instante…" : <>Finalizar compra · {brlCents(total)} <Icon n="lock" /></>}</button>
        {!ready && <p className="hint">Para comprar, complete seu cadastro de identificação em <Link href="/conta">Conta</Link>.</p>}
        <p className="ck-trust"><Icon n="lock" /> Pagamento em custódia: o valor só vai para a artista depois que você recebe.</p>
      </aside>
    </div>
  );
}

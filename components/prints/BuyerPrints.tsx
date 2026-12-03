"use client";
import { useEffect, useMemo, useState } from "react";
import { setScalePaper } from "@/components/ScaleLive";
import { BuyButtons } from "@/components/shop/BuyButtons";
import { brlCents, cm, frameHex } from "@/lib/format";
import { PrintMockup } from "./PrintMockup";
import { CustomSizeForm } from "./CustomSize";
import type { CustomInfo, PrintOption } from "@/lib/prints";

type Art = { title: string; image_path?: string | null; w: number; h: number; img_w?: number | null; img_h?: number | null };
const KIND = { quadro: ["Quadro ou pôster", "Pronto para pendurar"], fineart: ["Fine art", "Papel de algodão, para emoldurar"] } as const;

/** Escolha de print pelo comprador: tipo (quadro/pôster ou fine art), acabamento, tamanho e cor da moldura,
 *  com a prévia na parede mudando junto. */
export function BuyerPrints({ options, artist, workId, art, canBuy = true, demo = false, custom = null }: { options: PrintOption[]; artist: string; workId: string; art: Art; canBuy?: boolean; demo?: boolean; custom?: CustomInfo | null }) {
  const kinds = useMemo(() => (["quadro", "fineart"] as const).filter((k) => options.some((o) => (o.kind || "fineart") === k)), [options]);
  const [kind, setKind] = useState<"quadro" | "fineart">(kinds[0] || "fineart");
  const inKind = options.filter((o) => (o.kind || "fineart") === kind);
  const products = useMemo(() => [...new Map(inKind.map((o) => [o.product_id, o])).values()], [inKind]);
  const [pid, setPid] = useState(products[0]?.product_id);
  const prod = products.find((p) => p.product_id === pid) || products[0];
  const sizes = inKind.filter((o) => o.product_id === prod?.product_id);
  const [sid, setSid] = useState<string | undefined>(sizes[0]?.size_id);
  const cur = sizes.find((o) => o.size_id === sid) || sizes[0];
  const colors = cur?.colors || [];
  const [color, setColor] = useState<string | null>(colors[0] || null);
  const col = colors.length ? (color && colors.includes(color) ? color : colors[0]) : null;

  // ao trocar de tipo ou acabamento, mantém o tamanho mais parecido
  const pickProduct = (id: string) => { const next = inKind.filter((o) => o.product_id === id); const same = next.find((o) => o.label === cur?.label); setPid(id); setSid((same || next[0])?.size_id); };
  const pickKind = (k: "quadro" | "fineart") => { setKind(k); const first = options.find((o) => (o.kind || "fineart") === k); setPid(first?.product_id); setSid(first?.size_id); };

  // o boneco de escala da página acompanha o tamanho e a moldura escolhidos
  useEffect(() => { if (cur) setScalePaper({ w: cur.w_cm, h: cur.h_cm, label: cur.label, frame: cur.frame || "none", color: col, fit: cur.kind === "quadro" }); }, [cur, col]);
  useEffect(() => () => setScalePaper(null), []);
  if (!cur) return null;
  const o = options[0];
  const edition = o.edition === "limited"
    ? `Edição limitada de ${o.edition_max}${o.remaining != null ? ` · ${o.remaining === 1 ? "resta 1" : `restam ${o.remaining}`}` : ""}`
    : "Edição aberta";
  const from = (k: string) => brlCents(Math.min(...options.filter((x) => (x.kind || "fineart") === k).map((x) => x.price_cents)));
  const isQ = cur.kind === "quadro";
  const title = isQ ? `${cur.product_name} ${cur.label}${col ? ` · moldura ${col.toLowerCase()}` : ""}` : `Print ${cur.label}`;
  return (
    <section className="ob-prints" aria-label="Prints e quadros">
      <p className="obp-what">Reprodução impressa, autorizada por {artist}. Não é a obra original.</p>

      <PrintMockup art={art} p={{ w: cur.w_cm, h: cur.h_cm, label: cur.label, kind: isQ ? "quadro" : "fineart", frame: cur.frame || "none", color: col, crop: cur.crop }}
        sizes={sizes.map((z) => ({ w: z.w_cm, h: z.h_cm, label: z.label }))} />

      {kinds.length > 1 && <div className="obp-seg" role="radiogroup" aria-label="Tipo">{kinds.map((k) => (
        <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => pickKind(k)}>
          <b>{KIND[k][0]}</b><small>{KIND[k][1]} · a partir de {from(k)}</small></button>))}</div>}

      {products.length > 1 && <div className="obp-group"><p className="lab">{isQ ? "Acabamento" : "Papel"}</p>
        <div className="obp-chips" role="radiogroup" aria-label={isQ ? "Acabamento" : "Papel"}>{products.map((p) => (
          <button key={p.product_id} type="button" role="radio" aria-checked={p.product_id === prod.product_id} onClick={() => pickProduct(p.product_id)}>{p.product_name}</button>))}</div>
        {cur.finish && <p className="hint">{cur.finish}{cur.paper ? ` · ${cur.paper}` : ""}</p>}</div>}

      <div className="obp-group"><p className="lab">Tamanho</p>
        <div className="obp-sizes" role="radiogroup" aria-label="Tamanho">{sizes.map((z) => (
          <button key={z.size_id} type="button" role="radio" aria-checked={z.size_id === cur.size_id} onClick={() => setSid(z.size_id)}>
            <b>{/×/.test(z.label) ? `${z.label} cm` : z.label}</b>{!/×/.test(z.label) && <small>{cm(z.w_cm)} × {cm(z.h_cm)} cm</small>}<span>{brlCents(z.price_cents)}</span></button>))}</div></div>

      {colors.length > 0 && <div className="obp-group"><p className="lab">Cor da moldura · <span style={{ textTransform: "none" }}>{col}</span></p>
        <div className="obp-colors" role="radiogroup" aria-label="Cor da moldura">{colors.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={c === col} aria-label={c} title={c} onClick={() => setColor(c)} style={{ ["--sw" as any]: frameHex(c) }} />))}</div></div>}

      <p className="obp-ed"><b>{edition}</b>{isQ ? "Sem assinatura, enviado direto da gráfica" : o.signed ? (o.numbered ? `Assinado e numerado por ${artist}` : `Assinado por ${artist}`) : "Sem assinatura"}</p>
      <p className="ob-price">{brlCents(cur.price_cents)}<small>{title} · produzido sob demanda</small></p>
      {demo && !canBuy && <p className="obp-demo"><b>Exemplo.</b> Esta obra é de um artista de demonstração: o print mostra como a compra funciona, mas não pode ser comprado.</p>}
      {!isQ && <p className="obp-slow"><b>Prazo um pouco maior.</b> O fine art é mais detalhado: cada impressão é conferida com atenção (cor, papel e acabamento) antes de sair, então leva alguns dias a mais que um quadro.</p>}
      {canBuy && <BuyButtons kind="print" work={workId} product={cur.product_id} size={cur.size_id} color={col} price={brlCents(cur.price_cents)} title={title} />}
      <p className="hint">Frete calculado pelo seu CEP na sacola. {isQ ? "Impresso e emoldurado depois do pagamento e enviado pronto para pendurar, com rastreio." : "Impresso por gráfica fine art homologada depois do pagamento e enviado com rastreio."}</p>
      {canBuy && custom && <CustomSizeForm info={custom} workId={workId} />}
    </section>
  );
}

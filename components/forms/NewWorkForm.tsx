"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Field } from "./Field";
import { Icon } from "../Icon";
import { Slab } from "../ui";
import { useToast } from "../Toast";
import { createWork } from "@/app/actions";
import { brl, CAT, parseMoney } from "@/lib/format";
import { PrintSupport, printFits } from "../prints/PrintSupport";
import { autoCrops, quadroFamilies, ratioKey, ratioOf, type AutoCrop } from "@/lib/printFormats";
import type { PrintProduct, PrintSize } from "@/lib/prints";

/* Cadastro de obra pensado para ser rápido: foto, título, técnica, tamanho e preço.
   O resto fica em "mais detalhes", opcional. Prints já ficam encaminhados com a própria foto. */
const TECNICAS: [string, string][] = [
  ["Óleo sobre tela", "painting"], ["Acrílica sobre tela", "painting"], ["Aquarela sobre papel", "paper"],
  ["Técnica mista", "mixed"], ["Desenho sobre papel", "paper"], ["Gravura", "edition"], ["Spray sobre tela", "painting"],
];
const YEAR = new Date().getFullYear();
const STEPS = ["Foto", "Sobre a obra", "Como vender", "Revisar"];
// tamanho mínimo da foto para o menor print (A4 a 300 dpi): 3508 × 2480 px
const PRINT_MIN: [number, number] = [3508, 2480];

export function NewWorkForm({ userId, pct, catalog }: { userId: string; pct: number; catalog?: { products: PrintProduct[]; sizes: PrintSize[]; avail: string[] | null } }) {
  const router = useRouter(); const toast = useToast(); const [pending, start] = useTransition();
  const [v, setV] = useState({ title: "", medium: "", cat: "painting", h: "", w: "", price: "", year: String(YEAR), desc: "", edition: "", repro: false, inc: true, depth: "", weight: "", prints: true, orig: true, consent: true });
  const [err, setErr] = useState<Record<string, string>>({}); const [status, setStatus] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; thumb: Blob; url: string; w: number; h: number; file: File; ow: number; oh: number } | null>(null);
  const [over, setOver] = useState(false);
  const on = (k: string) => (e: any) => setV({ ...v, [k]: e.target.value });
  const price = parseMoney(v.price);
  const printOk = !!photo && /^image\/(jpeg|png)$/.test(photo.file.type) && photo.file.size <= 50 * 1048576
    && (catalog ? printFits(catalog.products, catalog.sizes, catalog.avail, { w: photo.ow, h: photo.oh }) > 0
      : Math.max(photo.ow, photo.oh) >= PRINT_MIN[0] && Math.min(photo.ow, photo.oh) >= PRINT_MIN[1]);

  const [pv, setPv] = useState(v);
  useEffect(() => { const t = setTimeout(() => setPv(v), 300); return () => clearTimeout(t); }, [v]);
  const preview = useMemo(() => ({ title: pv.title.trim() || "Sua obra", year: +pv.year || YEAR, h: Math.max(5, +pv.h || 100), w: Math.max(5, +pv.w || 80),
    gen: { g: "mono", seed: 7, p: ["#DAD6CF", "#C6C2BA", "#8B6A4F"] }, preview: photo?.url || null, img_w: photo?.w, img_h: photo?.h }), [pv, photo]);

  async function take(f?: File | null) {
    if (!f || !/^image\//.test(f.type)) return;
    let bmp: ImageBitmap;
    try { bmp = await createImageBitmap(f); } catch { toast("Não consegui abrir essa imagem. Tente uma foto em JPG ou PNG."); return; }
    const M = 1600, k = Math.min(1, M / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob: Blob = await new Promise((r) => cv.toBlob((b) => r(b!), "image/jpeg", 0.85));
    const kt = Math.min(1, 560 / Math.max(bmp.width, bmp.height));
    const ct = document.createElement("canvas"); ct.width = Math.round(bmp.width * kt); ct.height = Math.round(bmp.height * kt);
    ct.getContext("2d")!.drawImage(bmp, 0, 0, ct.width, ct.height);
    const thumb: Blob = await new Promise((r) => ct.toBlob((b) => r(b!), "image/jpeg", 0.8));
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto({ blob, thumb, url: URL.createObjectURL(blob), w: cv.width, h: cv.height, file: f, ow: bmp.width, oh: bmp.height });
    setErr({ ...err, photo: "" });
  }

  // passo a passo: 0 foto · 1 sobre a obra · 2 como vender · 3 revisar
  const [step, setStep] = useState(0);
  function errorsFor(st: number) {
    const e: Record<string, string> = {};
    if (st === 0 && !photo) e.photo = "Escolha uma foto da obra para continuar.";
    if (st === 1) {
      if (!v.title.trim()) e.title = "Dê um nome pra obra.";
      if (!v.medium.trim()) e.medium = "Escolha ou escreva a técnica.";
      if (!(+v.h >= 5 && +v.h <= 600)) e.h = "Entre 5 e 600 cm.";
      if (!(+v.w >= 5 && +v.w <= 600)) e.w = "Entre 5 e 600 cm.";
      if (!(+v.year >= 1950 && +v.year <= YEAR)) e.year = `Entre 1950 e ${YEAR}.`;
    }
    if (st === 2) {
      if (v.orig && !(price >= 1)) e.price = "Informe o preço do original.";
      if (!v.orig && !printOk) e.sell = "Pra vender só prints, a foto precisa servir pra pelo menos um tamanho (veja a lista), em JPG ou PNG. Volte ao passo 1 e troque por uma maior.";
    }
    return e;
  }
  function go(to: number) {
    if (to > step) for (let st = step; st < to; st++) {
      const e = errorsFor(st);
      if (Object.keys(e).length) { setErr(e); setStatus("Falta pouco: confira o que está marcado."); setStep(st);
        setTimeout(() => document.getElementById(e.photo ? "f-photo" : e.sell ? "f-sell" : "i-" + Object.keys(e)[0])?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); return; }
    }
    setErr({}); setStatus(""); setStep(to);
    document.getElementById("nf-steps")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (step < 3) { go(step + 1); return; }
    for (let st = 0; st < 3; st++) if (Object.keys(errorsFor(st)).length) { go(3); return; }
    setStatus("");
    start(async () => {
      const sb = createClient(); const id = crypto.randomUUID(), path = `${userId}/${id}.jpg`;
      const [{ error }] = await Promise.all([
        sb.storage.from("works").upload(path, photo!.blob, { contentType: "image/jpeg" }),
        sb.storage.from("works").upload(`${userId}/${id}-t.jpg`, photo!.thumb, { contentType: "image/jpeg", cacheControl: "31536000" }),
      ]);
      if (error) { setStatus("Não foi possível enviar a foto: " + error.message); return; }
      // prints: a foto original (sem redução) vai para o cofre privado e vira o arquivo de impressão
      let master: { path: string; w: number; h: number } | null = null;
      if ((v.prints || !v.orig) && !v.repro && printOk) {
        const ext = photo!.file.type === "image/png" ? "png" : "jpg", mp = `${userId}/${id}.${ext}`;
        const up = await sb.storage.from("print-masters").upload(mp, photo!.file, { contentType: photo!.file.type });
        if (!up.error) master = { path: mp, w: photo!.ow, h: photo!.oh };
      }
      // quadros: formatos que combinam com a obra, já enquadrados pelo centro (a artista ajusta depois, se quiser)
      let crops: AutoCrop[] = [];
      if (master && catalog) {
        const fams = quadroFamilies(ratioOf(photo!.ow, photo!.oh), catalog.sizes.map((z) => ratioKey(z.w_cm, z.h_cm)));
        if (fams.length) {
          setStatus("Preparando os formatos de quadro…");
          try {
            crops = await autoCrops(photo!.file, fams,
              async (p, b) => !(await sb.storage.from("print-masters").upload(p, b, { contentType: "image/jpeg" })).error,
              (k) => `${userId}/${id}-quadro-${k.replace(".", "")}.jpg`);
          } catch { crops = []; }
          setStatus("");
        }
      }
      const r = await createWork({ title: v.title, year: +v.year, cat: v.cat, medium: v.medium, h: +v.h, w: +v.w, edition: v.edition, price: v.orig ? price : 0, original_for_sale: v.orig, description: v.desc,
        gen: {}, reproduction: v.repro, depth_cm: +v.depth.replace(/\D/g, "") || null, ship_included: v.inc, weight_kg: +v.weight.replace(",", ".") || null,
        image_path: path, img_w: photo!.w, img_h: photo!.h, prints_wanted: (v.prints || !v.orig) && !v.repro, print_master: master,
        prints_consent: (v.prints || !v.orig) && !v.repro && v.consent && !!master, print_crops: crops });
      if (!r.ok) { setStatus(r.error!); return; }
      toast("Obra enviada! A curadoria responde em até 3 dias úteis."); router.push(`/artista/obras/${r.data!.slug}`);
    });
  }

  return (
    <section className="acq nw" aria-labelledby="nf-t" style={{ marginTop: "clamp(28px,4vw,48px)" }}>
      <div className="acq-aside"><p className="lab">Prévia</p><h2 id="nf-t">Assim ela aparece.</h2>
        <div className="preview-slab" aria-live="polite"><Slab a={preview} label="Em curadoria" /></div></div>
      <div className="acq-main">
        <form className="form" onSubmit={submit} noValidate>
          <ol className="nw-steps" id="nf-steps" aria-label="Passos">{STEPS.map((t, i) => (
            <li key={t} className={(i === step ? "now " : "") + (i < step ? "done" : "")}>
              <button type="button" onClick={() => go(i)} aria-current={i === step ? "step" : undefined}><i>{i < step ? "✓" : i + 1}</i><span>{t}</span></button></li>))}</ol>

          {step === 0 && <>
            <div className="nw-hello"><h3>Que bom ter sua obra aqui.</h3><p>São 4 passos rápidos. Comece pela foto: é ela que o colecionador vê primeiro.</p></div>
            <div className={"field" + (err.photo ? " bad" : "")} id="f-photo"><span className="lab">Foto da obra</span>
              <label className={"drop nw-drop" + (over ? " over" : "") + (photo ? " has" : "")} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => take(e.target.files?.[0])} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {photo ? <img src={photo.url} alt="" /> : <Icon n="upload" />}
                <b>{photo ? "Trocar foto" : "Escolher foto"}</b>
                <span>{photo ? `${photo.ow} × ${photo.oh} px${printOk ? " · ótima para prints" : ""}` : "De frente, com boa luz e sem moldura. Quanto maior, melhor (serve também para os prints)."}</span>
              </label>
              <p className="err">{err.photo || ""}</p>
            </div>
          </>}

          {step === 1 && <>
            <div className="nw-hello"><h3>Conte sobre a obra.</h3><p>O básico para a curadoria e para quem vai comprar.</p></div>
            <Field name="title" label="Nome da obra" placeholder="Ex.: Campo de Anil III" value={v.title} onChange={on("title")} error={err.title} />
            <div className={"field" + (err.medium ? " bad" : "")}><span className="lab">Técnica</span>
              <div className="nw-chips" role="group" aria-label="Técnica">{TECNICAS.map(([t, c]) => (
                <button key={t} type="button" aria-pressed={v.medium === t} onClick={() => setV({ ...v, medium: t, cat: c })}>{t}</button>))}</div>
              <input id="i-medium" value={v.medium} onChange={on("medium")} placeholder="Ou escreva: ex. Óleo e folha de ouro sobre linho" />
              <p className="err">{err.medium || ""}</p>
            </div>
            <div className="two">
              <Field name="h" label="Altura (cm)" inputMode="decimal" placeholder="Ex.: 100" value={v.h} onChange={on("h")} error={err.h} />
              <Field name="w" label="Largura (cm)" inputMode="decimal" placeholder="Ex.: 80" value={v.w} onChange={on("w")} error={err.w} />
            </div>
            <p className="hint" style={{ marginTop: -6 }}>Arte digital? Use o tamanho em que você imagina a obra impressa.</p>
            <details className="nw-more" open={!!err.year}>
              <summary className="lab">Mais detalhes (opcional)</summary>
              <div className="two">
                <Field name="year" label="Ano" inputMode="numeric" value={v.year} onChange={on("year")} error={err.year} />
                <Field as="select" name="cat" label="Categoria" value={v.cat} onChange={on("cat")}>{Object.keys(CAT).map((k) => <option key={k} value={k}>{CAT[k]}</option>)}</Field>
              </div>
              <Field as="textarea" name="desc" rows={3} label="Sobre a obra" placeholder="O que ela investiga, como foi feita… (ajuda a curadoria e quem compra)" value={v.desc} onChange={on("desc")} />
              <Field name="edition" label="Edição" placeholder="Obra única" value={v.edition} onChange={on("edition")} />
            </details>
          </>}

          {step === 2 && <>
            <div className="nw-hello"><h3>Como você quer vender?</h3><p>Dá para vender o original, prints, ou os dois. Prints são uma renda contínua: seguem à venda mesmo depois que o original for vendido.</p></div>
            <div className="nw-sell" role="radiogroup" aria-label="O que você vende" id="f-sell">
              <button type="button" role="radio" aria-checked={v.orig} onClick={() => setV({ ...v, orig: true })}>
                <b>O original</b><span>A peça física, única. Você pode vender prints também.</span></button>
              <button type="button" role="radio" aria-checked={!v.orig} onClick={() => setV({ ...v, orig: false })}>
                <b>Só prints</b><span>Arte digital, ou o original fica com você. A foto vira o arquivo de impressão.</span></button>
            </div>
            {err.sell && <p className="err">{err.sell}</p>}

            {v.orig && <Field name="price" label="Preço do original (com frete)" placeholder="R$ 0" inputMode="numeric" aside={price ? `Você recebe ${brl(price - Math.round((price * pct) / 100))}` : ""}
              value={v.price} onChange={on("price")} onBlur={() => price && setV({ ...v, price: brl(price) })} error={err.price} />}
            {v.orig && <p className="hint"><b>Frete grátis para quem compra:</b> o preço já inclui o envio. Você embala e despacha com rastreio (<a href="/guia-de-envio" target="_blank" style={{ textDecoration: "underline" }}>guia de embalagem</a>).</p>}

            {!v.repro && v.orig && <label className="check nw-prints"><input type="checkbox" checked={v.prints} onChange={(e) => setV({ ...v, prints: e.target.checked })} />
              <span><b>Também quero vender prints desta obra.</b> {printOk ? "Sua foto tem qualidade para impressão." : "A foto não serve para nenhum tamanho (pequena ou não é JPG/PNG). Pode seguir: depois da aprovação você envia um arquivo maior."}</span></label>}
            {!v.repro && (v.prints || !v.orig) && catalog && <PrintSupport products={catalog.products} sizes={catalog.sizes} avail={catalog.avail} dims={photo ? { w: photo.ow, h: photo.oh } : null} />}
            {!v.repro && (v.prints || !v.orig) && <label className="check nw-consent"><input type="checkbox" checked={v.consent} onChange={(e) => setV({ ...v, consent: e.target.checked })} />
              <span><b>Autorizo a PONCI a vender prints desta obra com os valores sugeridos.</b> Quando a curadoria aprovar, os prints entram à venda sozinhos. Você pode mudar valores, ajustar o enquadramento ou pausar quando quiser.</span></label>}
          </>}

          {step === 3 && <>
            <div className="nw-hello"><h3>Tudo certo? Confira e envie.</h3><p>A curadoria responde em até 3 dias úteis. Só depois disso a obra aparece na galeria.</p></div>
            <dl className="nw-review">
              <dt>Obra</dt><dd>{v.title || "—"}<button type="button" className="linkbtn" onClick={() => go(1)}>editar</button></dd>
              <dt>Técnica e tamanho</dt><dd>{v.medium || "—"} · {v.h || "?"} × {v.w || "?"} cm · {v.year}<button type="button" className="linkbtn" onClick={() => go(1)}>editar</button></dd>
              <dt>Venda</dt><dd>{v.orig ? `Original por ${price ? brl(price) : "—"}${!v.repro && v.prints ? " + prints" : ""}` : "Só prints"}<button type="button" className="linkbtn" onClick={() => go(2)}>editar</button></dd>
              {!v.repro && (v.prints || !v.orig) && <><dt>Prints</dt><dd>{printOk ? (v.consent ? "Entram à venda sozinhos na aprovação, com os valores sugeridos" : "Você confere os valores e autoriza depois da aprovação") : "Depois da aprovação, envie um arquivo maior"}<button type="button" className="linkbtn" onClick={() => go(2)}>editar</button></dd></>}
              {v.orig && price > 0 && <><dt>Você recebe</dt><dd>{brl(price - Math.round((price * pct) / 100))} pelo original</dd></>}
            </dl>
          </>}

          <p className="form-status" role="alert">{status}</p>
          <div className="form-actions nw-nav">
            {step > 0 && <button type="button" className="linkbtn" disabled={pending} onClick={() => go(step - 1)}><Icon n="left" /> Voltar</button>}
            <button className="btn" type="submit" disabled={pending}>{pending ? (status || "Enviando…") : step < 3 ? <>Continuar <Icon n="right" /></> : <>Enviar para curadoria <Icon n="right" /></>}</button>
          </div>
        </form>
      </div>
    </section>
  );
}

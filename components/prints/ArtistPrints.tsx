"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/Toast";
import { Icon } from "@/components/Icon";
import { Markdown } from "@/components/Markdown";
import { brlCents, parseCents, masterPxNeeded, masterFits, cm } from "@/lib/format";
import * as P from "@/app/print-actions";
import { imageDims } from "./imageDims";
import { CropTool } from "./CropTool";
import { autoCrops, fitsKey, quadroFamilies, ratioKey } from "@/lib/printFormats";
import type { PrintProduct, PrintSize, PrintOffer, PrintOfferSize } from "@/lib/prints";

type Quote = { final: number; fixed: number; artist_fee: number; payment_fee: number; tax: number; commission: number; signed_extra: number;
  print: number; prep: number; packaging: number; shipping: number; commission_pct: number; payment_fee_pct: number; tax_pct: number };
const key = (p: string, s: string) => `${p}|${s}`;
const STATUS = { draft: ["Rascunho", "t-open"], active: ["À venda", "t-pub"], paused: ["Pausado", "t-closed"] } as const;

/** Configuração de prints de uma obra aprovada: edição, papéis e tamanhos, remuneração, arquivo-mestre e autorização. */
/* valores sugeridos para a artista por tamanho (ela pode mudar); fora da tabela, cresce com a área */
const SUGGEST: Record<string, number> = { A4: 4000, A3: 6000, A2: 10000, "50 × 70": 14000,
  "15 × 20": 2000, "20 × 30": 3000, "30 × 30": 3500, "30 × 40": 4000, "40 × 40": 5000, "40 × 60": 6000, "60 × 60": 8000, "60 × 90": 10000 };
const GROUP = { fineart: ["Fine art", "Papel de algodão de museu. Pode ser assinado por você."], quadro: ["Quadros e pôsteres", "Prontos para pendurar, impressos e enviados direto ao comprador pela gráfica. Sem assinatura."] } as const;
const suggest = (z: PrintSize) => SUGGEST[z.label] ?? Math.round((4000 * Math.pow((z.w_cm * z.h_cm) / 623.7, 0.6)) / 500) * 500;

export function ArtistPrints({ workId, userId, products, sizes, rulesReady, saved, prefill = null, wanted = false, avail = null, aspect = null, crops: crops0 = {} }: {
  workId: string; userId: string; products: PrintProduct[]; sizes: PrintSize[]; rulesReady: boolean; avail?: string[] | null; aspect?: number | null; crops?: Record<string, { w: number; h: number }>;
  saved: { offer: PrintOffer; sizes: PrintOfferSize[] } | null;
  prefill?: { path: string; w: number; h: number } | null; wanted?: boolean;
}) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const o = saved?.offer;
  const [ed, setEd] = useState({ edition: o?.edition || "open", max: o?.edition_max ? String(o.edition_max) : "", signed: !!o?.signed, numbered: !!o?.numbered });
  const money = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
  // formato da obra (do arquivo-mestre, senão da foto): quadros só nos tamanhos com a mesma proporção, para não cortar
  const ratioOf = (w?: number | null, h?: number | null) => (w && h ? Math.min(w, h) / Math.max(w, h) : null);
  const firstRatio = ratioOf(o?.master_w, o?.master_h) ?? ratioOf(prefill?.w, prefill?.h) ?? (aspect ? Math.min(aspect, 1 / aspect) : null);
  // formato do tamanho (lado menor / maior), como o banco guarda o recorte: "0.750", "0.667", "1.000"
  const zkey = (z: PrintSize) => ratioKey(z.w_cm, z.h_cm);
  const [crops, setCrops] = useState<Record<string, { w: number; h: number }>>(crops0);
  const fitsRatio = (z: PrintSize, ratio: number | null) => ratio != null && fitsKey(ratio, zkey(z));
  // quadros: só os formatos que combinam com a obra (vertical, horizontal ou quadrado), já enquadrados
  const famsFor = (ratio: number | null) => quadroFamilies(ratio, sizes.map(zkey));
  const sizesFor = (p: PrintProduct, ratio: number | null) => sizes.filter((z) => (!avail || avail.includes(key(p.id, z.id)))
    && (!p.aspect_strict || (famsFor(ratio).includes(zkey(z)) && (fitsRatio(z, ratio) || !!crops[zkey(z)]))));
  const qprods = products.filter((p) => p.kind === "quadro");
  const [cropping, setCropping] = useState<string | null>(null);
  const [pick, setPick] = useState<Record<string, string>>(() => {
    if (saved?.sizes.length) return Object.fromEntries(saved.sizes.map((s) => [key(s.product_id, s.size_id), money(s.artist_fee_cents)]));
    // sugestão: o primeiro papel fine art e os quadros (todos os acabamentos), em todos os tamanhos que servem
    const fa = products.filter((p) => (p.kind || "fineart") === "fineart").slice(0, 1), qd = products.filter((p) => p.kind === "quadro");
    return Object.fromEntries([...fa, ...qd].flatMap((p) => sizesFor(p, firstRatio).map((z) => [key(p.id, z.id), money(suggest(z))])));
  });
  const [fee, setFee] = useState(() => (saved?.sizes[0] ? money(saved.sizes[0].artist_fee_cents) : ""));
  // sem oferta salva: começa com um valor sugerido por tamanho (A4 menor, 50×70 maior)
  const [custom, setCustom] = useState(() => !saved?.sizes.length || new Set(saved.sizes.map((s) => s.artist_fee_cents)).size > 1);
  const eff = (k: string) => (custom ? pick[k] : fee);
  const [master, setMaster] = useState<{ path: string; w: number; h: number; name?: string } | null>(o?.master_path ? { path: o.master_path, w: o.master_w!, h: o.master_h! }
    : prefill ? { ...prefill, name: "Foto enviada no cadastro" } : null);
  const [upl, setUpl] = useState(""); const [quotes, setQuotes] = useState<Record<string, Quote | string>>({});
  const [auth, setAuth] = useState<{ body: string; sha256: string } | null>(null); const [agree, setAgree] = useState(false);
  const [open, setOpen] = useState(!!o || wanted);
  const ready = !o && wanted && !!prefill;   // tudo encaminhado no cadastro: só conferir e autorizar
  const locked = (o?.sold_count || 0) > 0;
  const dpi = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p.min_dpi])), [products]);
  const ratio = ratioOf(master?.w, master?.h) ?? firstRatio;
  const visible = new Set(products.flatMap((p) => sizesFor(p, ratio).map((z) => key(p.id, z.id))));

  // prévia de preço por linha marcada (espera o artista parar de digitar)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const next: Record<string, Quote | string> = {};
      await Promise.all(Object.keys(pick).map(async (k) => {
        const c = parseCents(eff(k)); const [p, s] = k.split("|");
        if (c == null || c < 100) { next[k] = custom ? "Informe quanto você recebe neste tamanho." : "Informe quanto você quer receber por print."; return; }
        const r = await P.printQuote(p, s, ed.signed, c); next[k] = r.ok ? (r.data as Quote) : (r.error || "Sem prévia.");
      }));
      setQuotes(next);
    }, 450);
    return () => clearTimeout(timer.current);
  }, [pick, ed.signed, fee, custom]);

  // enquadramento automático: formatos de quadro que combinam mas não batem exatamente são recortados pelo centro
  const missing = master && qprods.length && ratio != null && !/\.tiff?$/i.test(master.path) ? famsFor(ratio).filter((k) => !fitsKey(ratio, k) && !crops[k]) : [];
  const [autoMsg, setAutoMsg] = useState(""); const autoRan = useRef("");
  useEffect(() => {
    if (!master || !missing.length || autoRan.current === master.path + missing.join()) return;
    autoRan.current = master.path + missing.join();
    (async () => {
      setAutoMsg("Ajustando a obra aos formatos de quadro…");
      try {
        const sb = createClient();
        const { data, error } = await sb.storage.from("print-masters").download(master.path);
        if (error || !data) throw new Error("download");
        const made = await autoCrops(data, missing, async (p, b) => !(await sb.storage.from("print-masters").upload(p, b, { contentType: "image/jpeg" })).error,
          (k) => `${userId}/${workId}/quadro-${k.replace(".", "")}-${crypto.randomUUID().slice(0, 8)}.jpg`);
        const next = { ...crops };
        for (const c of made) { const { key: k, ...cr } = c; const r = await P.setPrintCrop(workId, k, cr); if (r.ok) next[k] = { w: c.w, h: c.h }; }
        setCrops(next);
        if (!o) setPick((pk) => { const n = { ...pk };
          qprods.forEach((p) => sizes.filter((z) => made.some((m) => m.key === zkey(z)) && (!avail || avail.includes(key(p.id, z.id)))).forEach((z) => { if (!(key(p.id, z.id) in n)) n[key(p.id, z.id)] = money(suggest(z)); }));
          return n; });
        router.refresh();
      } catch { /* sem enquadramento automático: dá para enquadrar à mão */ }
      setAutoMsg("");
    })();
  }, [master?.path, missing.join()]);

  if (!rulesReady || !products.length || !sizes.length) return (
    <div className="pr-intro"><p>Em breve você poderá liberar reproduções impressas desta obra. O original continua como está, e os prints seguem à venda mesmo depois que ele for vendido.</p>
      <p className="hint">A PONCI está homologando gráficas, papéis e custos de impressão.</p></div>);

  async function upload(f: File) {
    if (!/^image\/(jpeg|png|tiff)$/.test(f.type)) { toast("Use JPEG, PNG ou TIFF."); return; }
    if (f.size > 50 * 1024 * 1024) { toast("O arquivo-mestre pode ter até 50 MB."); return; }
    setUpl("Lendo o arquivo…");
    const d = await imageDims(f);
    if (!d) { setUpl(""); toast("Não consegui ler as dimensões deste arquivo."); return; }
    setUpl(`Enviando ${(f.size / 1048576).toFixed(1)} MB…`);
    const ext = f.type === "image/png" ? "png" : f.type === "image/tiff" ? "tif" : "jpg";
    const path = `${userId}/${workId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await createClient().storage.from("print-masters").upload(path, f, { contentType: f.type });
    setUpl("");
    if (error) { toast("O envio falhou: " + error.message); return; }
    setMaster({ path, ...d, name: f.name });
  }

  const chosen = Object.keys(pick).filter((k) => visible.has(k));
  const save = (thenPreview: boolean, pk: Record<string, string> = pick) => start(async () => {
    const sizesArg = Object.keys(pk).filter((k) => visible.has(k)).map((k) => { const [product, size] = k.split("|"); return { product, size, fee_cents: parseCents(custom ? pk[k] : fee) || 0 }; });
    const r = await P.savePrintOffer({ work: workId, edition: ed.edition as "open" | "limited", max: ed.max ? +ed.max : null, signed: ed.signed, numbered: ed.numbered, sizes: sizesArg,
      master: master && master.path !== o?.master_path ? { path: master.path, w: master.w, h: master.h } : null });
    if (!r.ok) { toast(r.error!); return; }
    if (!thenPreview) { toast("Rascunho salvo. Nada vai para a vitrine sem a sua autorização."); router.refresh(); return; }
    const pv = await P.printAuthorizationPreview(r.data as string);
    if (!pv.ok) { toast(pv.error!); router.refresh(); return; }
    setAuth({ body: pv.data.body, sha256: pv.data.sha256 }); setAgree(false); router.refresh();
  });
  const publish = () => start(async () => {
    const r = await P.publishPrintOffer(o!.id, auth!.sha256);
    toast(r.ok ? "Prints à venda. A autorização ficou registrada." : r.error!); if (r.ok) { setAuth(null); router.refresh(); }
  });

  // quadros: um tamanho vale para todos os acabamentos (pôster, moldura, moldura com vidro); o comprador escolhe
  const qsizes = sizes.filter((z) => qprods.some((p) => sizesFor(p, ratio).some((x) => x.id === z.id)));
  const qkeys = (z: PrintSize) => qprods.filter((p) => sizesFor(p, ratio).some((x) => x.id === z.id)).map((p) => key(p.id, z.id));
  const short = (name: string) => name.replace(/^Quadro com /, "Moldura ").replace(/^Moldura moldura/, "Moldura");
  const addQuadros = () => { const n = { ...pick }; qsizes.forEach((z) => qkeys(z).forEach((k) => { if (!(k in n)) n[k] = money(suggest(z)); })); setPick(n); save(true, n); };
  const quadroSizes = () => {
    const fams = famsFor(ratio), colors = [...new Set(qprods.flatMap((p) => p.colors || []))];
    const famLabel = (k: string) => sizes.filter((z) => zkey(z) === k).map((z) => z.label).join(", ");
    if (ratio == null) return <p className="hint">Envie o arquivo para ver os tamanhos de quadro.</p>;
    return <>
      <p className="pr-pname"><b>Pôster, quadro com moldura ou com moldura e vidro</b>Quem escolhe o acabamento{colors.length ? ` e a cor da moldura (${colors.join(", ").toLowerCase()})` : ""} é o comprador. Você escolhe só os tamanhos e quanto recebe. Aparecem só os tamanhos no formato da obra.</p>
      {autoMsg && <p className="hint">{autoMsg}</p>}
      {!autoMsg && !qsizes.length && <p className="hint">Nenhum tamanho de quadro combina com o formato desta obra{master && /\.tiff?$/i.test(master.path) ? " (arquivo TIFF: para quadros, envie JPG ou PNG)" : ""}.</p>}
      {fams.some((k) => crops[k]) && <p className="hint">Enquadrado automaticamente pelo centro.{" "}{fams.filter((k) => crops[k]).map((k) => (
        <button key={k} type="button" className="linkbtn" disabled={!master || pending} onClick={() => setCropping(k)}>Ajustar {famLabel(k)}</button>))}</p>}
      {cropping && master && <CropTool masterPath={master.path} ratio={+cropping} label={famLabel(cropping)} userId={userId} workId={workId}
        onCancel={() => setCropping(null)} onDone={async (c) => {
          const r = await P.setPrintCrop(workId, cropping, c);
          if (!r.ok) { toast(r.error!); return; }
          setCrops({ ...crops, [cropping]: { w: c.w, h: c.h } }); setCropping(null);
          toast(o?.status === "active" ? "Enquadramento salvo. Autorize de novo para voltar à vitrine." : "Enquadramento salvo."); router.refresh();
        }} />}
      {o && qsizes.length > 0 && !qsizes.some((z) => qkeys(z).some((k) => k in pick)) && <div className="pr-ready">
        <p><b>Quadros prontos para esta obra:</b> {qsizes.map((z) => z.label).join(", ")} cm, nos três acabamentos. Adicione às vendas com os valores sugeridos (dá para mudar depois).</p>
        <button type="button" className="btn" disabled={pending || !!autoMsg} onClick={addQuadros}>Adicionar quadros às vendas <Icon n="right" /></button></div>}
      <ul className="pr-sizes">{qsizes.map((z) => {
        const ks = qkeys(z), on = ks.some((k) => k in pick), first = ks.find((k) => k in pick);
        const qs = ks.map((k) => [k, quotes[k]] as const).filter(([, q]) => q && typeof q !== "string") as [string, Quote][];
        const err = ks.map((k) => quotes[k]).find((q) => typeof q === "string") as string | undefined;
        const cr = !fitsRatio(z, ratio) ? crops[zkey(z)] : null, need = masterPxNeeded(z.w_cm, z.h_cm, qprods[0]?.min_dpi || 150);
        const fw = cr ? cr.w : master?.w || 0, fh = cr ? cr.h : master?.h || 0;
        return (
          <li key={z.id} className={on ? "on" : ""}>
            <label className="check"><input type="checkbox" checked={on} onChange={(e) => { const n = { ...pick }; ks.forEach((k) => { if (e.target.checked) n[k] = pick[first || ""] || money(suggest(z)); else delete n[k]; }); setPick(n); }} />
              <span><b>{z.label}</b> {cm(z.w_cm)} × {cm(z.h_cm)} cm</span></label>
            {on && <>
              {custom ? <label className="field pr-fee"><span className="lab">Você recebe neste tamanho</span><input inputMode="decimal" value={pick[first!] || ""} placeholder="R$ 0,00"
                onChange={(e) => { const n = { ...pick }; ks.forEach((k) => (n[k] = e.target.value)); setPick(n); }} /></label>
                : <span className="pr-you"><span className="lab">Você recebe</span>{parseCents(fee) ? brlCents(parseCents(fee)!) : "—"}</span>}
              <div className="pr-quote">{qs.length ? <><span className="lab">Comprador paga</span>
                <span className="pr-qlist">{qs.map(([k, q]) => <span key={k}>{short(qprods.find((p) => k.startsWith(p.id))?.name || "")} <b>{brlCents(q.final)}</b></span>)}</span></>
                : <span className="hint">{err || "Calculando…"}</span>}</div>
              {master && <p className={"hint pr-res" + (masterFits(fw, fh, need) ? "" : " bad")}>{cr ? "Enquadrado · " : ""}{masterFits(fw, fh, need) ? "Resolução ok" : `Arquivo pequeno: precisa de ${need[0]} × ${need[1]} px`}</p>}
            </>}
          </li>);
      })}</ul>
    </>;
  };

  if (!open) return (
    <div className="pr-intro">
      <p>Libere prints desta obra em 3 passos: envie o arquivo, diga quanto quer receber por print e autorize. O original continua como está, e os prints seguem à venda mesmo depois que ele for vendido.</p>
      <button type="button" className="btn" onClick={() => setOpen(true)}>Liberar prints <Icon n="right" /></button>
    </div>);

  return (
    <div className="pr">
      {o && <p className="pr-state"><span className={"tag " + STATUS[o.status][1]}>{STATUS[o.status][0]}</span>
        {o.sold_count > 0 && <span>{o.sold_count} vendido{o.sold_count > 1 ? "s" : ""}{o.edition === "limited" ? ` de ${o.edition_max}` : ""}</span>}
        {o.status === "active" && <button type="button" className="linkbtn" disabled={pending} onClick={() => start(async () => { const r = await P.pausePrintOffer(o.id); toast(r.ok ? "Venda de prints pausada." : r.error!); router.refresh(); })}>Pausar venda</button>}</p>}
      {!o && master && !autoMsg && <div className="pr-ready"><p><b>Quer colocar os prints à venda agora?</b> Um clique e entram na galeria nos tamanhos que o arquivo permite, com os valores sugeridos. Dá para mudar depois.</p>
        <button type="button" className="btn" disabled={pending} onClick={() => start(async () => { const r = await P.publishSuggestedPrints(workId); toast(r.ok ? `Prints à venda em ${r.data} opç${r.data === 1 ? "ão" : "ões"}. A autorização ficou registrada.` : r.error!); if (r.ok) router.refresh(); })}>
          {pending ? "Publicando…" : <>Colocar à venda com os valores sugeridos <Icon n="check" /></>}</button>
        <p className="hint">Prefere escolher tamanhos e valores? Use os passos abaixo e clique em “Revisar e autorizar”.</p></div>}
      {!o && wanted && !prefill && <p className="pr-ready"><b>Quase lá.</b> Falta só o arquivo em alta resolução: envie no passo 1 abaixo. Os valores já estão sugeridos.</p>}
      {o?.paused_reason && <p className="sale-alert"><Icon n="info" />A PONCI pausou estes prints: {o.paused_reason}</p>}
      {locked && <p className="hint">Já houve venda: tipo de edição, tiragem, assinatura e numeração ficam como estão.</p>}

      <fieldset className="pr-box" disabled={pending}>
        <legend className="lab">01 · Arquivo para impressão</legend>
        <p className="hint">A imagem em alta resolução da obra, que vai para a gráfica (JPEG, PNG ou TIFF, até 50 MB). Fica num cofre privado: só você e a PONCI acessam. Não é a foto da vitrine.</p>
        <label className="btn ghost pr-up"><Icon n="upload" /> {master ? "Trocar arquivo" : "Enviar arquivo-mestre"}
          <input type="file" accept="image/jpeg,image/png,image/tiff" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} /></label>
        {upl ? <p className="hint">{upl}</p> : master && <p className="hint">{master.name ? `${master.name} · ` : ""}{master.w} × {master.h} px</p>}
      </fieldset>

      <fieldset className="pr-box" disabled={pending}>
        <legend className="lab">02 · Quanto você quer receber por print</legend>
        {!custom && <label className="field pr-main-fee"><span className="lab">Você recebe por print vendido</span>
          <input inputMode="decimal" value={fee} placeholder="R$ 0,00" onChange={(e) => setFee(e.target.value)} /></label>}
        <label className="check"><input type="checkbox" checked={custom} onChange={(e) => {
          if (e.target.checked) setPick(Object.fromEntries(Object.keys(pick).map((k) => [k, pick[k] || fee])));
          setCustom(e.target.checked); }} /><span>Quero um valor diferente para cada tamanho</span></label>
        <p className="hint">Esse valor é seu, limpo. O preço ao comprador já soma a impressão, a embalagem, as taxas e a comissão da PONCI.</p>
      </fieldset>

      <fieldset className="pr-box" disabled={pending}>
        <legend className="lab">03 · Papéis, quadros e tamanhos</legend>
        {(["fineart", "quadro"] as const).filter((g) => products.some((p) => (p.kind || "fineart") === g)).map((g) => <div key={g} className="pr-group">
        {products.some((p) => p.kind === "quadro") && <p className="pr-gname"><b>{GROUP[g][0]}</b><span className="hint">{GROUP[g][1]}</span></p>}
        {g === "quadro" && quadroSizes()}
        {g === "fineart" && products.filter((p) => (p.kind || "fineart") === g && sizesFor(p, ratio).length > 0).map((p) => (
          <div key={p.id} className="pr-prod">
            <p className="pr-pname"><b>{p.name}</b>{[p.paper, p.finish].filter(Boolean).join(" · ")}{p.colors?.length ? ` · moldura ${p.colors.join(", ").toLowerCase()} (o comprador escolhe)` : ""}{p.description && <small>{p.description}</small>}</p>
            {sizesFor(p, ratio).some((z) => !(key(p.id, z.id) in pick)) && <button type="button" className="linkbtn pr-all" onClick={() => {
              const n = { ...pick };
              sizesFor(p, ratio).forEach((z) => { if (!(key(p.id, z.id) in n)) n[key(p.id, z.id)] = money(suggest(z)); }); setPick(n);
            }}>Marcar todos os tamanhos</button>}
            <ul className="pr-sizes">{sizesFor(p, ratio).map((z) => {
              const k = key(p.id, z.id), on = k in pick, q = quotes[k], need = masterPxNeeded(z.w_cm, z.h_cm, dpi[p.id]);
              return (
                <li key={z.id} className={on ? "on" : ""}>
                  <label className="check"><input type="checkbox" checked={on} onChange={(e) => { const n = { ...pick }; if (e.target.checked) n[k] = money(suggest(z)); else delete n[k]; setPick(n); }} />
                    <span><b>{z.label}</b> {cm(z.w_cm)} × {cm(z.h_cm)} cm</span></label>
                  {on && <>
                    {custom ? <label className="field pr-fee"><span className="lab">Você recebe neste tamanho</span><input inputMode="decimal" value={pick[k]} placeholder="R$ 0,00" onChange={(e) => setPick({ ...pick, [k]: e.target.value })} /></label>
                      : <span className="pr-you"><span className="lab">Você recebe</span>{parseCents(fee) ? brlCents(parseCents(fee)!) : "—"}</span>}
                    <div className="pr-quote">{typeof q === "string" ? <span className="hint">{q}</span> : q ? <>
                      <span className="lab">Comprador paga</span><b>{brlCents(q.final)}</b>
                      <details><summary className="hint">Ver a conta</summary><dl className="pr-bd">
                        <dt>Impressão</dt><dd>{brlCents(q.print)}</dd>{q.prep > 0 && <><dt>Preparo</dt><dd>{brlCents(q.prep)}</dd></>}
                        <dt>Embalagem</dt><dd>{brlCents(q.packaging)}</dd>{q.shipping > 0 && <><dt>Frete-base</dt><dd>{brlCents(q.shipping)}</dd></>}
                        {q.signed_extra > 0 && <><dt>Ida até você para assinar</dt><dd>{brlCents(q.signed_extra)}</dd></>}
                        <dt><b>Você</b></dt><dd><b>{brlCents(q.artist_fee)}</b></dd>
                        <dt>Taxa de pagamento ({String(q.payment_fee_pct).replace(".", ",")}%)</dt><dd>{brlCents(q.payment_fee)}</dd>
                        <dt>Impostos ({String(q.tax_pct).replace(".", ",")}%)</dt><dd>{brlCents(q.tax)}</dd>
                        <dt>PONCI ({String(q.commission_pct).replace(".", ",")}%)</dt><dd>{brlCents(q.commission)}</dd>
                      </dl></details></> : <span className="hint">Calculando…</span>}</div>
                    {master && (() => { const cr = p.aspect_strict && !fitsRatio(z, ratio) ? crops[zkey(z)] : null; const fw = cr ? cr.w : master.w, fh = cr ? cr.h : master.h;
                      return <p className={"hint pr-res" + (masterFits(fw, fh, need) ? "" : " bad")}>{cr ? "Recortado · " : ""}{masterFits(fw, fh, need) ? "Resolução ok" : `Arquivo pequeno: precisa de ${need[0]} × ${need[1]} px (${p.min_dpi} dpi)`}</p>; })()}
                  </>}
                </li>);
            })}</ul>
          </div>))}
        </div>)}
      </fieldset>

      <details className="pr-box pr-more" open={ed.edition === "limited" || ed.signed}>
        <summary className="lab">Mais opções: edição limitada, assinatura e numeração</summary>
        <p className="hint">Sem mexer aqui, a edição é aberta e o print vai direto da gráfica ao comprador, sem assinatura.</p>
        <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="pr-row">
          {(["open", "limited"] as const).map((v) => <label key={v} className="check"><input type="radio" name="pr-ed" checked={ed.edition === v} disabled={locked} onChange={() => setEd({ ...ed, edition: v, numbered: v === "limited" && ed.numbered })} />
            <span><b>{v === "open" ? "Aberta" : "Limitada"}</b>{v === "open" ? ": sem limite de exemplares." : ": tiragem máxima somando todos os tamanhos."}</span></label>)}
        </div>
        {ed.edition === "limited" && <label className="field" style={{ maxWidth: 220 }}><span className="lab">Tiragem máxima</span>
          <input inputMode="numeric" value={ed.max} disabled={locked} onChange={(e) => setEd({ ...ed, max: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="Ex.: 30" /></label>}
        <label className="check"><input type="checkbox" checked={ed.signed} disabled={locked} onChange={(e) => setEd({ ...ed, signed: e.target.checked })} />
          <span><b>Assinado por mim.</b> A gráfica envia cada exemplar fine art para você assinar e despachar ao comprador, com rastreio. Quadros e pôsteres vão direto, sem assinatura.</span></label>
        {ed.edition === "limited" && <label className="check"><input type="checkbox" checked={ed.numbered} disabled={locked} onChange={(e) => setEd({ ...ed, numbered: e.target.checked, signed: e.target.checked || ed.signed })} />
          <span><b>Numerado</b> (ex.: 3/30). A PONCI controla a numeração.</span></label>}
        </fieldset>
      </details>

      {o?.status === "active" && <p className="hint">Salvar mudanças tira os prints da vitrine até você autorizar as novas condições.</p>}
      <div className="pr-acts">
        <button type="button" className="btn" disabled={pending || !chosen.length || !master || !!upl || chosen.some((k) => (parseCents(eff(k)) || 0) < 100)} onClick={() => save(true)}>{pending ? "Salvando…" : <>Revisar e autorizar <Icon n="right" /></>}</button>
        <button type="button" className="linkbtn" disabled={pending || !chosen.length} onClick={() => save(false)}>Salvar rascunho</button>
      </div>

      {auth && <div className="pr-auth" role="dialog" aria-label="Autorização de reprodução">
        <div className="pr-auth-doc"><Markdown text={auth.body} /></div>
        <p className="hint">Impressão digital do texto (SHA-256): {auth.sha256.slice(0, 16)}…</p>
        <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>Li e autorizo estas reproduções, nestas condições.</span></label>
        <div className="pr-acts">
          <button type="button" className="btn" disabled={!agree || pending} onClick={publish}>{pending ? "Publicando…" : <>Autorizo e publico <Icon n="check" /></>}</button>
          <button type="button" className="linkbtn" onClick={() => setAuth(null)}>Voltar</button>
        </div>
      </div>}
    </div>
  );
}

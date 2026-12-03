"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Scale } from "@/components/Scale";
import { PrintSupport } from "@/components/prints/PrintSupport";
import { CurateActions } from "@/components/admin-client";
import { imageUrl } from "@/components/ArtImage";
import { brl, CAT, dateBR, dims, printOnly } from "@/lib/format";
import type { PrintProduct, PrintSize } from "@/lib/prints";

type W = { id: string; title: string; slug: string; year: number; h: number; w: number; cat: string; medium: string; price: number; edition?: string | null;
  description?: string[] | null; image_path?: string | null; img_w?: number | null; img_h?: number | null; original_for_sale?: boolean | null; reproduction?: boolean | null;
  print_master_path?: string | null; print_master_w?: number | null; print_master_h?: number | null; prints_wanted?: boolean | null; prints_consent_at?: string | null;
  created_at: string; changes_requested_at?: string | null; curation_note?: string | null;
  artist: { id: string; display_name: string; city?: string; practice?: string; bio?: string; member_code?: string; created_at?: string } };
type Props = {
  w: W; masterUrl?: string; log: { title: string; decision: string; note: string; created_at: string }[];
  mine: { id: string; title: string; price: number; h: number; w: number; status: string; original_for_sale?: boolean | null; image_path?: string | null; slug: string }[];
  peers: { price: number; h: number; w: number }[]; all: { id: string; title: string; image_path: string; artist: string }[];
  catalog: { products: PrintProduct[]; sizes: PrintSize[]; avail: string[] | null } | null;
};

/* ---------- análise da foto (no navegador, sobre a imagem de 1600 px) ---------- */
type Analysis = { hist: number[]; dark: number; bright: number; mean: number; sharp: number; cast: "quente" | "fria" | null; palette: string[]; border: boolean };
async function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
function analyze(img: HTMLImageElement): Analysis {
  const M = 800, k = Math.min(1, M / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const hist = new Array(64).fill(0), gray = new Float32Array(W * H), buckets = new Map<number, number>();
  let dark = 0, bright = 0, sum = 0, rs = 0, bs = 0, ns = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i], gg = d[i + 1], b = d[i + 2], y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    gray[p] = y; sum += y; hist[Math.min(63, y >> 2)]++;
    if (y < 6) dark++; else if (y > 249) bright++;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    if (mx - mn < 40 && y > 40 && y < 230) { rs += r; bs += b; ns++; }           // quase neutros: denunciam a cor da luz
    const q = ((r >> 5) << 6) | ((gg >> 5) << 3) | (b >> 5); buckets.set(q, (buckets.get(q) || 0) + 1);
  }
  const n = W * H;
  // nitidez: variância do laplaciano (estimativa: depende da obra, textura lisa pontua baixo)
  let ls = 0, ls2 = 0, ln = 0;
  for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) {
    const p = y * W + x, L = gray[p - W] + gray[p + W] + gray[p - 1] + gray[p + 1] - 4 * gray[p];
    ls += L; ls2 += L * L; ln++;
  }
  const sharp = ln ? ls2 / ln - (ls / ln) ** 2 : 0;
  const cast = ns > n * 0.02 ? ((rs - bs) / ns > 14 ? "quente" : (bs - rs) / ns > 14 ? "fria" : null) : null;
  const palette = [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([q]) => {
    const r = ((q >> 6) & 7) * 32 + 16, gg = ((q >> 3) & 7) * 32 + 16, b = (q & 7) * 32 + 16; return `rgb(${r},${gg},${b})`; });
  // moldura/parede: borda de 3% muito uniforme e diferente do miolo
  const bw = Math.max(2, Math.round(Math.min(W, H) * 0.03)); let bsum = 0, bsq = 0, bn = 0, csum = 0, cn = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = gray[y * W + x], edge = x < bw || y < bw || x >= W - bw || y >= H - bw;
    if (edge) { bsum += v; bsq += v * v; bn++; } else if (x > W * 0.3 && x < W * 0.7 && y > H * 0.3 && y < H * 0.7) { csum += v; cn++; }
  }
  const bstd = Math.sqrt(Math.max(0, bsq / bn - (bsum / bn) ** 2));
  const border = bstd < 8 && Math.abs(bsum / bn - csum / Math.max(1, cn)) > 25;
  return { hist: hist.map((h) => h / n), dark: dark / n, bright: bright / n, mean: sum / n, sharp, cast, palette, border };
}
/* dHash 9×8: impressão digital visual para achar a mesma imagem (mesmo com outro tamanho ou compressão) */
async function dhash(src: string): Promise<bigint | null> {
  try {
    const img = await loadImg(src);
    const c = document.createElement("canvas"); c.width = 9; c.height = 8;
    const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(img, 0, 0, 9, 8);
    const d = g.getImageData(0, 0, 9, 8).data; let h = BigInt(0);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const a = (y * 9 + x) * 4, b = (y * 9 + x + 1) * 4;
      const ya = d[a] * 0.3 + d[a + 1] * 0.59 + d[a + 2] * 0.11, yb = d[b] * 0.3 + d[b + 1] * 0.59 + d[b + 2] * 0.11;
      h = (h << BigInt(1)) | (ya > yb ? BigInt(1) : BigInt(0));
    }
    return h;
  } catch { return null; }
}
const hamming = (a: bigint, b: bigint) => { let x = a ^ b, n = 0; while (x) { n += Number(x & BigInt(1)); x >>= BigInt(1); } return n; };
const thumb = (p: string) => imageUrl(/\.jpg$/.test(p) && !p.endsWith("-t.jpg") ? p.replace(/\.jpg$/, "-t.jpg") : p);
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const CHECK: [string, string][] = [
  ["foto", "A foto está nítida, de frente, sem reflexo e com a cor fiel."],
  ["recorte", "Só a obra aparece: sem parede, moldura ou fundo em volta."],
  ["dados", "Título, técnica, medidas e ano estão completos e coerentes."],
  ["autoria", "A obra é da artista (não é cópia nem imagem de terceiros)."],
  ["preco", "O preço faz sentido para o tamanho, a técnica e a trajetória."],
  ["linha", "Combina com a linha curatorial da PONCI."],
];
const FIX: Record<string, string> = {
  foto: "Envie uma nova foto da obra: de frente, com luz natural difusa, sem reflexo e com a cor mais fiel possível.",
  recorte: "Recorte a foto para que só a obra apareça, sem parede, moldura ou fundo ao redor.",
  dados: "Revise os dados da obra (título, técnica completa, medidas em cm e ano).",
  autoria: "Precisamos confirmar a autoria: envie fotos do processo ou da obra no ateliê.",
  preco: "Reveja o preço do original: está fora da faixa de obras parecidas na rede. Se quiser, conversamos sobre valores.",
  linha: "Conte um pouco mais sobre a obra (o que ela investiga e como foi feita) para a curadoria entender o contexto.",
};

export function CurationDesk({ w, masterUrl, log, mine, peers, all, catalog }: Props) {
  const photo = w.image_path ? imageUrl(w.image_path) : null;
  const po = printOnly(w);
  /* visualizar */
  const [bg, setBg] = useState<"claro" | "cinza" | "escuro">("cinza");
  const [zoom, setZoom] = useState(false);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  /* análise */
  const [an, setAn] = useState<Analysis | null>(null); const [anErr, setAnErr] = useState("");
  useEffect(() => { if (!photo) return; loadImg(photo).then((i) => setAn(analyze(i))).catch(() => setAnErr("Não consegui analisar a foto.")); }, [photo]);
  /* duplicadas */
  const [dup, setDup] = useState<{ state: "" | "run" | "done"; hits: { id: string; title: string; artist: string; image_path: string; d: number }[]; n: number }>({ state: "", hits: [], n: 0 });
  const dupRun = useRef(false);
  async function findDup() {
    if (!w.image_path || dupRun.current) return; dupRun.current = true; setDup({ state: "run", hits: [], n: 0 });
    const me = await dhash(thumb(w.image_path)); if (me == null) { setDup({ state: "done", hits: [], n: 0 }); return; }
    const hits: typeof dup.hits = []; let n = 0;
    for (let i = 0; i < all.length; i += 8) {
      const part = await Promise.all(all.slice(i, i + 8).map(async (x) => ({ x, h: await dhash(thumb(x.image_path)) })));
      for (const { x, h } of part) { if (h == null) continue; n++; const d = hamming(me, h); if (d <= 12) hits.push({ ...x, d }); }
      setDup({ state: "run", hits: [...hits], n });
    }
    setDup({ state: "done", hits: hits.sort((a, b) => a.d - b.d), n });
  }
  /* proporção da foto × medidas informadas */
  const pr = w.img_w && w.img_h ? w.img_w / w.img_h : null, dr = w.w / w.h;
  const ratioOff = pr ? Math.abs(pr - dr) / dr : 0;
  /* preço */
  const area = w.h * w.w, ppc = !po && w.price > 0 ? w.price / area : 0;
  const peerPpc = peers.map((p) => p.price / (p.h * p.w)), mineOrig = mine.filter((m) => m.original_for_sale !== false && m.price > 0);
  const med = median(peerPpc), mineMed = median(mineOrig.map((m) => m.price / (m.h * m.w)));
  const pct = peerPpc.length ? Math.round((peerPpc.filter((x) => x <= ppc).length / peerPpc.length) * 100) : null;
  /* resolução para print */
  const mw = w.print_master_w || w.img_w || 0, mh = w.print_master_h || w.img_h || 0;
  const maxCm = (dpi: number) => `${Math.floor((mw / dpi) * 2.54)} × ${Math.floor((mh / dpi) * 2.54)} cm`;
  const preset = useMemo(() => CHECK.filter(([k]) => checks[k] === false).map(([k]) => "• " + FIX[k]).join("\n"), [checks]);

  const verdict = (ok: boolean | null, txt: string) => <span className={"cd-v " + (ok == null ? "" : ok ? "ok" : "bad")}>{ok == null ? "·" : ok ? "✓" : "!"} {txt}</span>;

  return (
    <div className="cd">
      <div className="cd-main">
        {/* visualização */}
        <section className="cd-box" aria-labelledby="cd-v">
          <header className="cd-h"><h2 id="cd-v" className="lab">Ver a obra</h2>
            <span className="cd-tools">
              {(["claro", "cinza", "escuro"] as const).map((b) => <button key={b} type="button" aria-pressed={bg === b} onClick={() => setBg(b)}>{b}</button>)}
              <button type="button" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>{zoom ? "Ajustar à tela" : "100% (pixels reais)"}</button>
            </span></header>
          <div className={`cd-stage bg-${bg}` + (zoom ? " zoom" : "")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photo ? <img src={zoom && masterUrl ? masterUrl : photo} alt={w.title} onClick={() => setZoom(!zoom)} /> : <p className="hint">Sem fotografia.</p>}
          </div>
          <p className="hint">{zoom ? (masterUrl ? "Arquivo em alta (o mesmo que vai para a gráfica). Role para percorrer." : "Foto da vitrine em tamanho real.") : "Clique na imagem para ver em 100%."}
            {w.image_path && <> · Busca reversa: <a href={`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(imageUrl(w.image_path))}`} target="_blank" rel="noreferrer">Google Lens</a> · <a href={`https://tineye.com/search?url=${encodeURIComponent(imageUrl(w.image_path))}`} target="_blank" rel="noreferrer">TinEye</a></>}</p>
        </section>

        {/* qualidade da foto */}
        <section className="cd-box" aria-labelledby="cd-q">
          <header className="cd-h"><h2 id="cd-q" className="lab">Qualidade da foto</h2><span className="hint">análise automática, para orientar o olhar</span></header>
          {anErr && <p className="hint">{anErr}</p>}
          {!an && !anErr && photo && <p className="hint">Analisando…</p>}
          {an && <div className="cd-q">
            <div className="cd-hist" aria-label="Histograma de luz">
              <svg viewBox="0 0 64 40" preserveAspectRatio="none">{an.hist.map((h, i) => { const v = Math.min(40, (h / Math.max(...an.hist)) * 40); return <rect key={i} x={i} y={40 - v} width={1} height={v} />; })}</svg>
              <span className="hint">sombras ← luz → altas luzes</span>
            </div>
            <ul className="cd-list">
              <li>{verdict(an.dark < 0.04 && an.bright < 0.04, an.bright >= 0.04 ? `Estourada: ${Math.round(an.bright * 100)}% em branco puro` : an.dark >= 0.04 ? `Escura: ${Math.round(an.dark * 100)}% em preto puro` : "Exposição equilibrada")}</li>
              <li>{verdict(an.sharp >= 40, an.sharp >= 120 ? "Nítida" : an.sharp >= 40 ? "Nitidez razoável" : "Pode estar desfocada (ou a obra é muito lisa)")}<small> · índice {Math.round(an.sharp)}</small></li>
              <li>{verdict(!an.cast, an.cast ? `Luz com tom ${an.cast === "quente" ? "amarelado" : "azulado"}: a cor pode não ser fiel` : "Sem tom de cor aparente")}</li>
              <li>{verdict(!an.border, an.border ? "Parece ter parede, moldura ou fundo em volta" : "Enquadramento só na obra")}</li>
              <li>{verdict(!pr ? null : ratioOff < 0.08, !pr ? "Sem dimensões da foto" : ratioOff < 0.08 ? `Proporção da foto bate com ${dims(w)}` : `Proporção da foto não bate com ${dims(w)} (diferença de ${Math.round(ratioOff * 100)}%)`)}</li>
              <li>{verdict((w.img_w || 0) >= 1200, `Foto da vitrine: ${w.img_w || "?"} × ${w.img_h || "?"} px`)}</li>
            </ul>
            <div className="cd-pal" aria-label="Paleta">{an.palette.map((c) => <span key={c} style={{ background: c }} title={c} />)}</div>
          </div>}
        </section>

        {/* parede */}
        <section className="cd-box" aria-labelledby="cd-s">
          <header className="cd-h"><h2 id="cd-s" className="lab">Na parede, em escala</h2><span className="hint">{dims(w)} ao lado de uma pessoa de 1,70 m</span></header>
          <Scale a={w} />
        </section>

        {/* prints */}
        {(w.prints_wanted || po) && <section className="cd-box" aria-labelledby="cd-p">
          <header className="cd-h"><h2 id="cd-p" className="lab">Prints</h2>
            <span className="hint">{w.print_master_path ? `Arquivo para impressão: ${mw} × ${mh} px` : "Sem arquivo para impressão ainda"}{w.prints_consent_at ? " · artista autorizou os valores sugeridos (publica sozinho na aprovação)" : ""}</span></header>
          {mw > 0 && <p className="hint">Maior tamanho: <b>{maxCm(300)}</b> em fine art (300 dpi) · <b>{maxCm(150)}</b> em quadro (150 dpi)</p>}
          {catalog && <PrintSupport products={catalog.products} sizes={catalog.sizes} avail={catalog.avail} dims={mw ? { w: mw, h: mh } : null} />}
        </section>}

        {/* originalidade */}
        <section className="cd-box" aria-labelledby="cd-o">
          <header className="cd-h"><h2 id="cd-o" className="lab">Originalidade</h2><span className="hint">compara a imagem com as {all.length} obras da rede</span></header>
          {dup.state === "" && <button type="button" className="btn sm ghost" disabled={!w.image_path} onClick={findDup}>Procurar imagens parecidas na rede <Icon n="search" /></button>}
          {dup.state === "run" && <p className="hint">Comparando… {dup.n} de {all.length}</p>}
          {dup.state === "done" && (dup.hits.length ? <ul className="cd-dups">{dup.hits.map((h) => (
            <li key={h.id}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={thumb(h.image_path)} alt="" />
              <span><b>{h.title}</b>{h.artist}<small>{h.d <= 4 ? "Praticamente idêntica" : h.d <= 8 ? "Muito parecida" : "Parecida"} (distância {h.d})</small></span></li>))}</ul>
            : <p className="cd-v ok">✓ Nenhuma imagem parecida entre as {dup.n} obras da rede.</p>)}
          <p className="hint">Para checar fora da rede, use a busca reversa (Google Lens ou TinEye) acima da imagem.</p>
        </section>
      </div>

      <aside className="cd-side">
        <section className="cd-box">
          <h2 className="lab">Ficha</h2>
          <dl className="cd-dl">
            <dt>Obra</dt><dd>{w.title}</dd>
            <dt>Técnica</dt><dd>{w.medium} · {CAT[w.cat]}</dd>
            <dt>Medidas</dt><dd>{dims(w)}{w.edition ? ` · ${w.edition}` : ""}</dd>
            <dt>Ano</dt><dd>{w.year}</dd>
            <dt>Venda</dt><dd>{po ? "Só print" : `Original ${brl(w.price)}`}{!po && w.prints_wanted ? " + prints" : ""}{w.reproduction ? " · reprodução" : ""}</dd>
            <dt>Enviada</dt><dd>{dateBR(w.created_at)}</dd>
          </dl>
          {w.description?.length ? <q className="cd-desc">{w.description.join(" ")}</q> : <p className="hint">Sem texto sobre a obra.</p>}
        </section>

        {!po && <section className="cd-box">
          <h2 className="lab">Preço</h2>
          <p className="cd-big">{brl(ppc)}<small> por cm²</small></p>
          <ul className="cd-list">
            <li>{peerPpc.length ? <>Mediana de {CAT[w.cat]?.toLowerCase()} na rede: <b>{brl(med)}/cm²</b>{pct != null ? ` · mais cara que ${pct}% delas` : ""}</> : "Ainda sem obras parecidas na rede para comparar."}</li>
            <li>{mineOrig.length ? <>Outras obras da artista: <b>{brl(mineMed)}/cm²</b> (mediana de {mineOrig.length})</> : "Primeira obra original da artista na rede."}</li>
            {peerPpc.length > 2 && ppc > med * 2.5 && <li className="cd-v bad">! Bem acima da faixa da rede</li>}
            {peerPpc.length > 2 && ppc < med / 2.5 && <li className="cd-v bad">! Bem abaixo da faixa da rede</li>}
          </ul>
        </section>}

        <section className="cd-box">
          <h2 className="lab">Artista</h2>
          <p><b>{w.artist.display_name}</b>{w.artist.city ? ` · ${w.artist.city}` : ""}<br /><span className="hint">{w.artist.practice}{w.artist.created_at ? ` · na rede desde ${dateBR(w.artist.created_at)}` : ""}</span></p>
          {w.artist.bio && <p className="hint">{w.artist.bio}</p>}
          <p className="hint">{mine.filter((m) => m.status === "published").length} publicadas · {mine.filter((m) => m.status === "sold").length} vendidas · {log.filter((l) => l.decision === "recusada").length} recusadas
            {w.artist.member_code && <> · <Link href={`/colecionador/artistas/${w.artist.member_code}`}>ver perfil</Link></>}</p>
          {mine.length > 0 && <div className="cd-mine">{mine.slice(0, 8).map((m) => m.image_path ? /* eslint-disable-next-line @next/next/no-img-element */ <img key={m.id} src={thumb(m.image_path)} alt={m.title} title={m.title} /> : null)}</div>}
          {log.length > 0 && <details><summary className="hint">Histórico de curadoria ({log.length})</summary>
            <ul className="cd-log">{log.map((l, i) => <li key={i}><b>{l.decision}</b> · {l.title} · {dateBR(l.created_at)}{l.note ? <small>“{l.note}”</small> : null}</li>)}</ul></details>}
        </section>

        <section className="cd-box cd-decide">
          <h2 className="lab">Checklist</h2>
          <ul className="cd-check">{CHECK.map(([k, t]) => (
            <li key={k}><span>{t}</span>
              <span className="cd-yn"><button type="button" aria-pressed={checks[k] === true} onClick={() => setChecks({ ...checks, [k]: true })}>ok</button>
                <button type="button" aria-pressed={checks[k] === false} onClick={() => setChecks({ ...checks, [k]: false })}>ajustar</button></span></li>))}</ul>
          {preset && <p className="hint">Os itens “ajustar” já entram no recado para a artista.</p>}
          {w.changes_requested_at && w.curation_note && <p className="curate-note">Ajustes pedidos em {dateBR(w.changes_requested_at)}: “{w.curation_note}”</p>}
          <div className="cd-acts"><CurateActions id={w.id} title={w.title} preset={preset} after="/admin/curadoria" /></div>
        </section>
      </aside>
    </div>
  );
}

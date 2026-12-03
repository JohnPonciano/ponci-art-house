"use client";
import { cm } from "@/lib/format";
import { fitsKey, quadroFamilies, ratioKey } from "@/lib/printFormats";
import type { PrintProduct, PrintSize } from "@/lib/prints";

type Dims = { w: number; h: number };
const zr = (z: PrintSize) => Math.min(z.w_cm, z.h_cm) / Math.max(z.w_cm, z.h_cm);

/** Um tamanho serve? Quadros: só no formato da obra (com enquadramento automático se for quase igual) e com resolução. */
function check(p: PrintProduct, z: PrintSize, d: Dims, fams: string[]) {
  const ratio = Math.min(d.w, d.h) / Math.max(d.w, d.h), k = ratioKey(z.w_cm, z.h_cm);
  if (p.aspect_strict && !fams.includes(k)) return null;                     // formato que não combina: nem aparece
  const crop = p.aspect_strict && !fitsKey(ratio, k);
  let fw = d.w, fh = d.h;
  if (crop) { const big = Math.max(d.w, d.h), small = Math.min(d.w, d.h); const cb = Math.min(big, small / zr(z)); fw = cb; fh = cb * zr(z); }
  const px = p.min_dpi / 2.54, need = [Math.ceil(Math.max(z.w_cm, z.h_cm) * px), Math.ceil(Math.min(z.w_cm, z.h_cm) * px)];
  return { ok: Math.max(fw, fh) >= need[0] && Math.min(fw, fh) >= need[1], crop, need };
}
const familiesFor = (sizes: PrintSize[], d: Dims | null) => (d ? quadroFamilies(Math.min(d.w, d.h) / Math.max(d.w, d.h), sizes.map((z) => ratioKey(z.w_cm, z.h_cm))) : []);

/** Quantos papel × tamanho a foto permite (formato e resolução). */
export function printFits(products: PrintProduct[], sizes: PrintSize[], avail: string[] | null, dims: Dims) {
  const fams = familiesFor(sizes, dims);
  return products.reduce((n, p) => n + sizes.filter((z) => (!avail || avail.includes(`${p.id}|${z.id}`)) && check(p, z, dims, fams)?.ok).length, 0);
}

/** No cadastro da obra: o que dá para vender com esta foto. Quadros aparecem só no formato da obra (vertical, horizontal ou
 *  quadrado), e o acabamento (pôster, moldura, moldura com vidro) fica a gosto do comprador. */
export function PrintSupport({ products, sizes, avail, dims }: { products: PrintProduct[]; sizes: PrintSize[]; avail: string[] | null; dims: Dims | null }) {
  const fams = familiesFor(sizes, dims);
  const has = (p: PrintProduct, z: PrintSize) => !avail || avail.includes(`${p.id}|${z.id}`);
  const fine = products.filter((p) => (p.kind || "fineart") === "fineart");
  const quad = products.filter((p) => p.kind === "quadro");
  const orient = dims ? (Math.abs(dims.w - dims.h) / Math.max(dims.w, dims.h) <= 0.1 ? "quadrada" : dims.w > dims.h ? "horizontal" : "vertical") : null;
  const show = (z: PrintSize) => (/×/.test(z.label) ? z.label : `${z.label} (${cm(z.w_cm)}×${cm(z.h_cm)})`);
  // quadros: um tamanho por linha, valendo para todos os acabamentos
  const qsizes = sizes.filter((z) => quad.some((p) => has(p, z))).map((z) => {
    const p = quad.find((x) => has(x, z))!;
    return { z, r: dims ? check(p, z, dims, fams) : { ok: true, crop: false, need: [0, 0] } };
  }).filter((x) => x.r);
  const finishes = quad.map((p) => p.name.replace(/^Quadro /, "").replace(/^com /, "com ")).join(", ").toLowerCase();
  const colors = [...new Set(quad.flatMap((p) => p.colors || []))];
  const fineRows = fine.map((p) => ({ p, list: sizes.filter((z) => has(p, z)).map((z) => ({ z, r: dims ? check(p, z, dims, fams)! : { ok: true, crop: false, need: [0, 0] } })) }));
  if (!quad.length && !fine.length) return null;
  const anyBlocked = [...qsizes.map((x) => x.r!), ...fineRows.flatMap((f) => f.list.map((x) => x.r))].some((r) => !r.ok);
  const anyAuto = qsizes.some((x) => x.r!.crop);
  return (
    <div className="psup" aria-live="polite">
      <p className="lab">{dims ? `O que dá para vender com esta foto${orient ? ` · obra ${orient}` : ""}` : "Modelos e tamanhos de print"}</p>
      {quad.length > 0 && <div className="psup-g"><b>Quadros e pôsteres</b>
        <div className="psup-row"><span className="psup-p">{finishes}<small> · o comprador escolhe{colors.length ? ` · moldura ${colors.join(", ").toLowerCase()}` : ""}</small></span>
          {qsizes.length ? <span className="psup-sizes">{qsizes.map(({ z, r }) => (
            <span key={z.id} className={r!.ok ? "ok" : "no"} title={!r!.ok ? `Precisa de ${r!.need[0]} × ${r!.need[1]} px` : r!.crop ? "Enquadrado automaticamente pelo centro" : "Disponível"}>{show(z)}{r!.crop ? " •" : ""}</span>))}</span>
            : <span className="hint">Nenhum tamanho de quadro combina com o formato desta obra.</span>}
        </div></div>}
      {fine.length > 0 && <div className="psup-g"><b>Fine art (papel de algodão)</b>
        {fineRows.map(({ p, list }) => (
          <div key={p.id} className="psup-row"><span className="psup-p">{p.name}</span>
            {list.length ? <span className="psup-sizes">{list.map(({ z, r }) => (
              <span key={z.id} className={r.ok ? "ok" : "no"} title={!r.ok ? `Precisa de ${r.need[0]} × ${r.need[1]} px` : "Disponível"}>{show(z)}</span>))}</span>
              : <span className="hint">Sem tamanhos no momento.</span>}
          </div>))}</div>}
      {dims && anyAuto && <p className="hint">• Formato quase igual ao da obra: enquadramos pelo centro, sozinho. Se quiser, você ajusta depois na seção de prints.</p>}
      {dims && anyBlocked && <p className="hint">Riscados: a foto é pequena para esse tamanho. Dá para seguir assim e, depois da aprovação, enviar um arquivo maior na seção de prints.</p>}
      {!dims && <p className="hint">Envie a foto: os quadros aparecem no formato da obra (vertical, horizontal ou quadrado).</p>}
    </div>
  );
}

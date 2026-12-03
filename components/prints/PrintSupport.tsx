"use client";
import { cm } from "@/lib/format";
import type { PrintProduct, PrintSize } from "@/lib/prints";

/** Quantos papel × tamanho a foto permite (formato e resolução). */
export function printFits(products: PrintProduct[], sizes: PrintSize[], avail: string[] | null, dims: { w: number; h: number }) {
  const ratio = Math.min(dims.w, dims.h) / Math.max(dims.w, dims.h);
  return products.reduce((n, p) => n + sizes.filter((z) => {
    if (avail && !avail.includes(`${p.id}|${z.id}`)) return false;
    const zr = Math.min(z.w_cm, z.h_cm) / Math.max(z.w_cm, z.h_cm);
    let fw = dims.w, fh = dims.h;
    if (p.aspect_strict && Math.abs(ratio - zr) > 0.03 * zr) { const big = Math.max(dims.w, dims.h), small = Math.min(dims.w, dims.h); const cb = Math.min(big, small / zr); fw = cb; fh = cb * zr; }
    const px = p.min_dpi / 2.54;
    return Math.max(fw, fh) >= Math.ceil(Math.max(z.w_cm, z.h_cm) * px) && Math.min(fw, fh) >= Math.ceil(Math.min(z.w_cm, z.h_cm) * px);
  }).length, 0);
}

const GROUP = { quadro: "Quadros e pôsteres", fineart: "Fine art (papel de algodão)" } as const;

/** No cadastro da obra: quais modelos e tamanhos de print a foto permite. Quadros só no formato da obra (sem corte);
 *  cada tamanho precisa de resolução mínima. Sem foto ainda, mostra o catálogo todo. */
export function PrintSupport({ products, sizes, avail, dims }: { products: PrintProduct[]; sizes: PrintSize[]; avail: string[] | null; dims: { w: number; h: number } | null }) {
  const ratio = dims ? Math.min(dims.w, dims.h) / Math.max(dims.w, dims.h) : null;
  const zr = (z: PrintSize) => Math.min(z.w_cm, z.h_cm) / Math.max(z.w_cm, z.h_cm);
  const rows = products.map((p) => {
    const list = sizes.filter((z) => !avail || avail.includes(`${p.id}|${z.id}`))
      .map((z) => {
        const crop = p.aspect_strict && ratio != null && Math.abs(ratio - zr(z)) > 0.03 * zr(z);
        const px = p.min_dpi / 2.54, need = [Math.ceil(Math.max(z.w_cm, z.h_cm) * px), Math.ceil(Math.min(z.w_cm, z.h_cm) * px)];
        // com recorte, a parte usada é menor: confere o lado que limita
        let fw = dims?.w || 0, fh = dims?.h || 0;
        if (crop && dims) { const r2 = zr(z), big = Math.max(dims.w, dims.h), small = Math.min(dims.w, dims.h);
          const cb = Math.min(big, small / r2), cs = cb * r2; fw = cb; fh = cs; }
        const ok = !dims || (Math.max(fw, fh) >= need[0] && Math.min(fw, fh) >= need[1]);
        return { z, ok, need, crop };
      });
    return { p, list };
  });
  const groups = (["quadro", "fineart"] as const).map((g) => ({ g, rows: rows.filter((r) => (r.p.kind || "fineart") === g) })).filter((x) => x.rows.length);
  if (!groups.length) return null;
  const anyBlocked = rows.some((r) => r.list.some((x) => !x.ok));
  return (
    <div className="psup" aria-live="polite">
      <p className="lab">{dims ? "O que dá para vender com esta foto" : "Modelos e tamanhos de print"}</p>
      {groups.map(({ g, rows }) => (
        <div key={g} className="psup-g"><b>{GROUP[g]}</b>
          {rows.map(({ p, list }) => (
            <div key={p.id} className="psup-row"><span className="psup-p">{p.name}{p.colors?.length ? <small> · moldura {p.colors.join(", ").toLowerCase()}</small> : null}</span>
              {list.length ? <span className="psup-sizes">{list.map(({ z, ok, need, crop }) => (
                <span key={z.id} className={(ok ? "ok" : "no") + (crop ? " cut" : "")} title={!ok ? `Precisa de ${need[0]} × ${need[1]} px` : crop ? "Com recorte: você escolhe a parte da obra depois da aprovação" : "Disponível"}>{/×/.test(z.label) ? z.label : `${z.label} (${cm(z.w_cm)}×${cm(z.h_cm)})`}{crop ? " ✂" : ""}</span>))}</span>
                : <span className="hint">{p.aspect_strict ? "Nenhum tamanho tem o formato desta obra (sairia cortada)." : "Sem tamanhos no momento."}</span>}
            </div>))}
        </div>))}
      {dims && rows.some((r) => r.list.some((x) => x.crop)) && <p className="hint">✂ Formato diferente da obra: depois da aprovação você recorta e escolhe a melhor parte.</p>}
      {dims && anyBlocked && <p className="hint">Riscados: a foto é pequena para esse tamanho. Dá para seguir assim e, depois da aprovação, enviar um arquivo maior na seção de prints.</p>}
      {!dims && <p className="hint">Envie a foto para ver quais servem: quadros só aparecem nos tamanhos com o mesmo formato da obra.</p>}
    </div>
  );
}

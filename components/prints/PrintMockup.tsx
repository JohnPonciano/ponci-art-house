"use client";
import { frameHex } from "@/lib/format";

const imageUrl = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/works/${path}`;
export type MockPrint = { w: number; h: number; label: string; kind: "fineart" | "quadro"; frame: "none" | "tradicional" | "tradicional_vidro"; color?: string | null;
  crop?: { x: number; y: number; cw: number; ch: number; w: number; h: number } | null };
type Art = { title: string; image_path?: string | null; w: number; h: number; img_w?: number | null; img_h?: number | null };

/** O print escolhido na parede, acima de um sofá de 2 m: o tamanho, a moldura e a cor aparecem como vão ficar.
 *  Tudo em centímetros reais, então trocar de tamanho mostra a diferença de verdade. */
export function PrintMockup({ art, p, sizes }: { art: Art; p: MockPrint; sizes: { w: number; h: number; label: string }[] }) {
  const r = p.crop ? p.crop.w / p.crop.h : art.img_w && art.img_h ? art.img_w / art.img_h : art.w / art.h;
  const land = r > 1.03, sq = Math.abs(r - 1) <= 0.03;
  const orient = (z: { w: number; h: number }) => sq ? [z.w, z.h] : land ? [Math.max(z.w, z.h), Math.min(z.w, z.h)] : [Math.min(z.w, z.h), Math.max(z.w, z.h)];
  const [pw, ph] = orient(p);
  // parede de 280 × 210 cm; sofá de 200 × 82; a obra fica 22 cm acima do encosto, centralizada
  const W = 280, H = 210, sofaTop = H - 82, cx = W / 2;
  const by = Math.max(10, sofaTop - 22 - ph), ax = cx - pw / 2, ay = by;
  const fw = p.frame === "none" ? 0 : Math.max(1.8, Math.min(3.2, Math.min(pw, ph) * 0.07));
  // área da imagem: quadro e pôster ocupam tudo (formato igual ao da obra); fine art tem margem branca
  const m = p.kind === "fineart" ? Math.min(pw, ph) * 0.06 : 0;
  // quadro e pôster: a imagem preenche a área interna (o formato já é o da obra); fine art: obra inteira dentro da margem
  let iw = pw - 2 * fw - 2 * m, ih = ph - 2 * fw - 2 * m;
  if (p.kind === "fineart") { if (iw / ih > r) iw = ih * r; else ih = iw / r; }
  const ix = ax + (pw - iw) / 2, iy = ay + (ph - ih) / 2;
  const src = art.image_path ? imageUrl(art.image_path) : null;
  const col = frameHex(p.color);
  const n = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");
  const size = /×/.test(p.label) ? `${n(pw)} × ${n(ph)} cm` : `${p.label} · ${n(pw)} × ${n(ph)} cm`;
  const what = p.kind === "quadro" ? (p.frame === "none" ? "pôster" : `quadro com moldura ${String(p.color || "").toLowerCase()}`) : "print fine art";
  return (
    <figure className="pmk">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Prévia: ${what} de ${size} de ${art.title}, na parede acima de um sofá de 2 metros`}>
        <defs>
          <linearGradient id="pmk-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".22" /><stop offset=".45" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" stopOpacity=".06" /></linearGradient>
          <filter id="pmk-sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="1.2" dy="2" stdDeviation="1.6" floodColor="#121211" floodOpacity=".35" /></filter>
        </defs>
        <rect width={W} height={H} className="pmk-wall" />
        {/* outros tamanhos do mesmo tipo, em contorno, para comparar */}
        {sizes.filter((z) => z.label !== p.label).map((z) => { const [w, h] = orient(z); return (
          <rect key={z.label} x={cx - w / 2} y={Math.max(10, sofaTop - 22 - h)} width={w} height={h} className="pmk-ghost" />); })}
        <g filter="url(#pmk-sh)">
          <rect x={ax} y={ay} width={pw} height={ph} fill={p.frame === "none" ? "#fbfaf7" : col} />
          {fw > 0 && <rect x={ax + fw} y={ay + fw} width={pw - 2 * fw} height={ph - 2 * fw} fill="#fbfaf7" />}
        </g>
        {src && p.crop ? (
          // recorte da artista: mostra só a parte escolhida da obra
          <svg x={ix} y={iy} width={iw} height={ih} viewBox={`${p.crop.x * 1000} ${p.crop.y * 1000} ${p.crop.cw * 1000} ${p.crop.ch * 1000}`} preserveAspectRatio="none">
            <image href={src} x="0" y="0" width="1000" height="1000" preserveAspectRatio="none" /></svg>)
          : src ? <image href={src} x={ix} y={iy} width={iw} height={ih} preserveAspectRatio="xMidYMid slice" /> : <rect x={ix} y={iy} width={iw} height={ih} className="pmk-art" />}
        {fw > 0 && <rect x={ax + fw} y={ay + fw} width={pw - 2 * fw} height={ph - 2 * fw} fill="none" stroke="rgba(0,0,0,.25)" strokeWidth=".4" />}
        {p.frame === "tradicional_vidro" && <rect x={ax + fw} y={ay + fw} width={pw - 2 * fw} height={ph - 2 * fw} fill="url(#pmk-glass)" />}
        <g className="pmk-sofa">
          <rect x={cx - 100} y={sofaTop} width="200" height="44" rx="7" />
          <rect x={cx - 108} y={sofaTop + 24} width="216" height="40" rx="8" />
          <rect x={cx - 98} y={H - 18} width="6" height="18" /><rect x={cx + 92} y={H - 18} width="6" height="18" />
        </g>
      </svg>
      <figcaption><b>{p.kind === "quadro" ? (p.frame === "none" ? "Pôster" : `Quadro · moldura ${String(p.color || "").toLowerCase()}`) : "Fine art"} · {size}</b> · acima de um sofá de 2 m{sizes.length > 1 ? " · em contorno, os outros tamanhos" : ""}</figcaption>
    </figure>
  );
}

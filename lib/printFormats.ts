/* Formatos de quadro: qual cabe na obra e o recorte automático pelo centro (feito no navegador). Mesma regra do banco
 * (_print_family_ok): quase quadrada -> só quadrados; retangular -> só retangulares parecidos (até 15%), ou o mais próximo. */

/** Formato do tamanho como o banco guarda o recorte: lado menor / maior, "0.750", "0.667", "1.000". */
export const ratioKey = (w: number, h: number) => (Math.min(w, h) / Math.max(w, h)).toFixed(3);
export const ratioOf = (w?: number | null, h?: number | null) => (w && h ? Math.min(w, h) / Math.max(w, h) : null);
/** O formato da obra já é o do tamanho (até 3% de diferença), sem recorte. */
export const fitsKey = (ratio: number, k: string) => Math.abs(ratio - +k) <= 0.03 * +k;

/** Formatos de quadro que fazem sentido para a obra. */
export function quadroFamilies(ratio: number | null, keys: string[]): string[] {
  if (ratio == null) return [];
  const uniq = [...new Set(keys)];
  if (ratio >= 0.9) return uniq.filter((k) => k === "1.000");
  const rect = uniq.filter((k) => k !== "1.000");
  const near = rect.filter((k) => Math.abs(ratio - +k) / +k <= 0.15);
  if (near.length) return near;
  const best = [...rect].sort((a, b) => Math.abs(ratio - +a) - Math.abs(ratio - +b))[0];
  return best ? [best] : [];
}

/** Maior retângulo no formato k, centralizado, na orientação da obra (frações da imagem + pixels). */
export function centerRect(W: number, H: number, k: number, scale = 1, pos = { x: 0.5, y: 0.5 }, orient: "v" | "h" = W > H ? "h" : "v") {
  const r = orient === "v" ? k : 1 / k;                   // largura / altura do recorte
  const fitW = Math.min(W, H * r), fitH = fitW / r;
  const cw = (fitW * scale) / W, ch = (fitH * scale) / H;
  const x = Math.min(1 - cw, Math.max(0, pos.x - cw / 2)), y = Math.min(1 - ch, Math.max(0, pos.y - ch / 2));
  return { x, y, cw, ch, outW: Math.round(cw * W), outH: Math.round(ch * H) };
}

/** Recorta e gera um JPEG que cabe no cofre (50 MB); se o navegador não der conta do tamanho todo, reduz só o necessário. */
export async function encodeCrop(bmp: ImageBitmap, sx: number, sy: number, sw: number, sh: number): Promise<{ blob: Blob; w: number; h: number }> {
  const LIMIT = 48 * 1048576;
  let w = sw, h = sh;
  for (let tries = 0; tries < 3; tries++) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d");
    if (g) {
      g.imageSmoothingQuality = "high";
      g.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
      for (const q of [0.95, 0.9, 0.85, 0.8]) {
        const b: Blob | null = await new Promise((res) => c.toBlob((bb) => res(bb), "image/jpeg", q));
        if (!b) break;
        if (b.size <= LIMIT) return { blob: b, w, h };
      }
    }
    const f = Math.min(0.85, Math.sqrt(16_000_000 / (w * h)) || 0.7); w = Math.round(w * f); h = Math.round(h * f);
  }
  throw new Error("encode");
}

export type AutoCrop = { key: string; path: string; w: number; h: number; x: number; y: number; cw: number; ch: number; auto: true };

/** Recortes automáticos (centro) para os formatos de quadro da obra que não batem exatamente. Envia ao cofre e devolve. */
export async function autoCrops(source: Blob | ImageBitmap, keys: string[], upload: (path: string, blob: Blob) => Promise<boolean>, pathFor: (k: string) => string): Promise<AutoCrop[]> {
  const bmp = source instanceof Blob ? await createImageBitmap(source) : source;
  const ratio = Math.min(bmp.width, bmp.height) / Math.max(bmp.width, bmp.height);
  const out: AutoCrop[] = [];
  for (const k of keys) {
    if (fitsKey(ratio, k)) continue;
    const r = centerRect(bmp.width, bmp.height, +k);
    const e = await encodeCrop(bmp, Math.round(r.x * bmp.width), Math.round(r.y * bmp.height), r.outW, r.outH);
    const path = pathFor(k);
    if (await upload(path, e.blob)) out.push({ key: k, path, w: e.w, h: e.h, x: r.x, y: r.y, cw: r.cw, ch: r.ch, auto: true });
  }
  return out;
}

"use client";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/Icon";

/** Recorte da obra num formato de quadro (ex.: 3:4). A artista arrasta a moldura e ajusta o tamanho; o recorte é feito
 *  aqui no navegador, sobre o arquivo em alta, e o arquivo recortado vai para o cofre (print-masters). */
export function CropTool({ masterPath, ratio, label, userId, workId, onDone, onCancel }: {
  masterPath: string; ratio: number; label: string; userId: string; workId: string;
  onDone: (c: { path: string; w: number; h: number; x: number; y: number; cw: number; ch: number }) => Promise<void>; onCancel: () => void;
}) {
  const [img, setImg] = useState<{ url: string; bmp: ImageBitmap; type: string } | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState("");
  const [orient, setOrient] = useState<"v" | "h">("v");
  const [scale, setScale] = useState(1); const [pos, setPos] = useState({ x: 0.5, y: 0.5 });
  const box = useRef<HTMLDivElement>(null); const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    let url = "";
    (async () => {
      const { data, error } = await createClient().storage.from("print-masters").download(masterPath);
      if (error || !data) { setErr("Não consegui abrir o arquivo da obra."); return; }
      const bmp = await createImageBitmap(data); url = URL.createObjectURL(data);
      setOrient(bmp.width > bmp.height ? "h" : "v"); setImg({ url, bmp, type: data.type });
    })();
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [masterPath]);

  if (err) return <div className="crop"><p className="sale-alert"><Icon n="info" />{err}</p><button type="button" className="linkbtn" onClick={onCancel}>Fechar</button></div>;
  if (!img) return <div className="crop"><p className="hint">Abrindo o arquivo em alta…</p></div>;

  // recorte em frações da imagem: maior retângulo no formato que cabe, vezes a escala
  const W = img.bmp.width, H = img.bmp.height;
  const r = orient === "v" ? ratio : 1 / ratio;                 // largura / altura do recorte
  const fitW = Math.min(W, H * r), fitH = fitW / r;
  const cw = (fitW * scale) / W, ch = (fitH * scale) / H;
  const x = Math.min(1 - cw, Math.max(0, pos.x - cw / 2)), y = Math.min(1 - ch, Math.max(0, pos.y - ch / 2));
  const outW = Math.round(cw * W), outH = Math.round(ch * H);

  const down = (e: React.PointerEvent) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: x + cw / 2, py: y + ch / 2 }; };
  const move = (e: React.PointerEvent) => {
    if (!drag.current || !box.current) return; const b = box.current.getBoundingClientRect();
    setPos({ x: drag.current.px + (e.clientX - drag.current.x) / b.width, y: drag.current.py + (e.clientY - drag.current.y) / b.height });
  };
  const save = async () => {
    setBusy("Recortando…");
    try {
      // Sempre JPEG de alta qualidade (o cofre aceita até 50 MB; PNG de arquivo grande passa disso).
      // Se o navegador não der conta da tela inteira (iPhone limita o tamanho do canvas), reduz só o necessário.
      const LIMIT = 48 * 1048576;
      let w = outW, h = outH, blob: Blob | null = null;
      for (let tries = 0; tries < 3 && !blob; tries++) {
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        const g = c.getContext("2d");
        if (g) {
          g.imageSmoothingQuality = "high";
          g.drawImage(img.bmp, Math.round(x * W), Math.round(y * H), outW, outH, 0, 0, w, h);
          for (const q of [0.95, 0.9, 0.85, 0.8]) {
            const b: Blob | null = await new Promise((res) => c.toBlob((bb) => res(bb), "image/jpeg", q));
            if (!b) break;
            if (b.size <= LIMIT) { blob = b; break; }
          }
        }
        if (!blob) { const k = Math.sqrt(16_000_000 / (w * h)) || 0.7; const f = Math.min(0.85, k); w = Math.round(w * f); h = Math.round(h * f); }
      }
      if (!blob) throw new Error("encode");
      setBusy(`Enviando ${(blob.size / 1048576).toFixed(1)} MB…`);
      const path = `${userId}/${workId}/recorte-${label.replace(/\D/g, "")}-${crypto.randomUUID()}.jpg`;
      const { error } = await createClient().storage.from("print-masters").upload(path, blob, { contentType: "image/jpeg" });
      if (error) { setErr("O envio falhou: " + error.message); setBusy(""); return; }
      await onDone({ path, w, h, x, y, cw, ch });
    } catch { setErr("Não consegui recortar este arquivo. Tente um JPG ou PNG menor."); }
    setBusy("");
  };
  return (
    <div className="crop" role="dialog" aria-label={`Recortar para ${label}`}>
      <p><b>Recorte para quadros {label}.</b> Arraste a moldura até a melhor parte da obra e ajuste o tamanho. O que fica fora não sai no quadro.</p>
      <div className="crop-stage" ref={box} style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, 560px, calc(68vh * ${W / H}))` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img.url} alt="" draggable={false} />
        <div className="crop-win" style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${cw * 100}%`, height: `${ch * 100}%` }}
          onPointerDown={down} onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)} />
      </div>
      <div className="crop-ctl">
        <label className="field"><span className="lab">Tamanho do recorte</span>
          <input type="range" min={40} max={100} value={Math.round(scale * 100)} onChange={(e) => setScale(+e.target.value / 100)} /></label>
        {Math.abs(ratio - 1) > 0.01 && <div className="nw-chips" role="group" aria-label="Orientação">
          <button type="button" aria-pressed={orient === "v"} onClick={() => setOrient("v")}>Em pé</button>
          <button type="button" aria-pressed={orient === "h"} onClick={() => setOrient("h")}>Deitado</button></div>}
        <span className="hint">{outW} × {outH} px</span>
      </div>
      <div className="pr-acts">
        <button type="button" className="btn" disabled={!!busy} onClick={save}>{busy || <>Usar este recorte <Icon n="check" /></>}</button>
        <button type="button" className="linkbtn" disabled={!!busy} onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}

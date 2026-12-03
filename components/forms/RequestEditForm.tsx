"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Field } from "./Field";
import { Icon } from "../Icon";
import { useToast } from "../Toast";
import { requestWorkEdit, cancelWorkEdit } from "@/app/actions";
import { brl, dateBR, parseMoney } from "@/lib/format";
import type { Work, WorkEdit } from "@/lib/data";

const LABEL: Record<string, string> = { title: "Título", year: "Ano", medium: "Técnica", h: "Altura", w: "Largura", edition: "Edição", description: "Descrição", image_path: "Foto", price: "Preço do original", original_for_sale: "O que vende" };

/* foto como no cadastro: versão de 1600 px para a vitrine e miniatura de 560 px */
async function resize(f: File) {
  const bmp = await createImageBitmap(f);
  const out = async (max: number, q: number) => {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const b: Blob = await new Promise((r) => c.toBlob((x) => r(x!), "image/jpeg", q));
    return { b, w: c.width, h: c.height };
  };
  return { main: await out(1600, 0.85), thumb: await out(560, 0.8) };
}

/** Obra já na galeria: a artista pede uma edição; a curadoria aprova e a mudança entra sozinha. Até lá, nada muda. */
export function RequestEditForm({ a, last, userId }: { a: Work; last: WorkEdit | null; userId: string }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [open, setOpen] = useState(false); const [err, setErr] = useState("");
  const [v, setV] = useState({ title: a.title, year: String(a.year), medium: a.medium, h: String(a.h), w: String(a.w), edition: a.edition || "", desc: (a.description || []).join("\n\n"), note: "",
    orig: a.original_for_sale !== false, price: a.original_for_sale !== false && a.price ? brl(a.price) : "" });
  const canSell = a.status === "published";
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const on = (k: keyof typeof v) => (e: any) => setV({ ...v, [k]: e.target.value });
  const pend = last?.status === "pending" ? last : null;

  const status = pend ? (
    <div className="edit-req">
      <p className="lab">Edição enviada · {dateBR(pend.created_at)}</p>
      <p>A curadoria está olhando: {Object.keys(pend.changes).filter((k) => LABEL[k]).map((k) => LABEL[k].toLowerCase()).join(", ")}. Até a aprovação, a obra continua como está na galeria.</p>
      <button type="button" className="linkbtn" disabled={pending} onClick={() => start(async () => { const r = await cancelWorkEdit(pend.id); toast(r.ok ? "Pedido de edição cancelado." : r.error!); router.refresh(); })}>Cancelar pedido</button>
    </div>) : last?.status === "rejected" && last.decided_at ? (
    <div className="edit-req off"><p className="lab">Edição não aceita · {dateBR(last.decided_at)}</p><p>“{last.reason}”</p></div>) : null;

  if (!open) return <>{status}<button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>{pend ? "Mudar o pedido de edição" : "Solicitar edição"} <Icon n="edit" /></button></>;

  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    start(async () => {
      let img: Record<string, unknown> = {};
      if (photo) {
        try {
          const r = await resize(photo.file); const id = crypto.randomUUID(), path = `${userId}/${id}.jpg`, sb = createClient();
          const [u1, u2] = await Promise.all([
            sb.storage.from("works").upload(path, r.main.b, { contentType: "image/jpeg" }),
            sb.storage.from("works").upload(`${userId}/${id}-t.jpg`, r.thumb.b, { contentType: "image/jpeg", cacheControl: "31536000" }),
          ]);
          if (u1.error || u2.error) { setErr("Não foi possível enviar a foto: " + (u1.error || u2.error)!.message); return; }
          img = { image_path: path, img_w: r.main.w, img_h: r.main.h };
        } catch { setErr("Não consegui abrir essa imagem. Tente uma foto em JPG ou PNG."); return; }
      }
      const sale = canSell ? { original_for_sale: v.orig, ...(v.orig ? { price: parseMoney(v.price) } : {}) } : {};
      if (canSell && v.orig && !(parseMoney(v.price) >= 1)) { setErr("Informe o preço do original."); return; }
      const r = await requestWorkEdit(a.id, { title: v.title, year: +v.year, medium: v.medium, h: +v.h.replace(",", "."), w: +v.w.replace(",", "."), edition: v.edition, description: v.desc, ...sale, ...img }, v.note);
      if (!r.ok) { setErr(r.error!); return; }
      toast("Pedido de edição enviado. A curadoria responde em até 3 dias úteis."); setOpen(false); router.refresh();
    });
  };
  return (
    <form className="form edit-work" onSubmit={submit} noValidate>
      <p className="hint">Mude só o que precisa. A obra continua na galeria como está até a curadoria aprovar; aprovada, a mudança entra sozinha.</p>
      <Field name="title" label="Título" value={v.title} onChange={on("title")} />
      <div className="two">
        <Field name="year" label="Ano" type="number" inputMode="numeric" value={v.year} onChange={on("year")} />
        <Field name="medium" label="Técnica" value={v.medium} onChange={on("medium")} />
      </div>
      <div className="three">
        <Field name="h" label="Altura (cm)" inputMode="decimal" value={v.h} onChange={on("h")} />
        <Field name="w" label="Largura (cm)" inputMode="decimal" value={v.w} onChange={on("w")} />
        <Field name="edition" label="Edição" placeholder="Obra única" value={v.edition} onChange={on("edition")} />
      </div>
      {canSell && <div className="field"><span className="lab">O que você vende</span>
        <div className="nw-chips" role="group" aria-label="O que você vende">
          <button type="button" aria-pressed={v.orig} onClick={() => setV({ ...v, orig: true })}>O original (e prints, se tiver)</button>
          <button type="button" aria-pressed={!v.orig} onClick={() => setV({ ...v, orig: false })}>Só prints</button></div></div>}
      {canSell && v.orig && <Field name="price" label="Preço do original (com frete)" placeholder="R$ 0" inputMode="numeric" value={v.price} onChange={on("price")}
        onBlur={() => { const n = parseMoney(v.price); if (n) setV({ ...v, price: brl(n) }); }} />}
      <Field as="textarea" name="desc" rows={5} label="Descrição" value={v.desc} onChange={on("desc")} />
      <div className="field"><span className="lab">Foto (opcional)</span>
        <label className="btn ghost sm" style={{ alignSelf: "flex-start" }}><Icon n="upload" /> {photo ? "Trocar a foto nova" : "Enviar foto nova"}
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { if (photo) URL.revokeObjectURL(photo.url); setPhoto({ file: f, url: URL.createObjectURL(f) }); } e.target.value = ""; }} /></label>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <span style={{ display: "flex", gap: 12, alignItems: "center" }}><img src={photo.url} alt="Foto nova" style={{ width: 96, height: 96, objectFit: "contain", background: "var(--slab-lt)" }} />
          <button type="button" className="linkbtn" onClick={() => { URL.revokeObjectURL(photo.url); setPhoto(null); }}>Manter a foto atual</button></span>}
        <p className="hint">A foto nova muda a vitrine. O arquivo dos prints continua o mesmo; para trocar, envie um novo na seção de prints.</p>
      </div>
      <Field name="note" label="Recado para a curadoria (opcional)" placeholder="Ex.: corrigi as medidas, a foto antiga estava torta" value={v.note} onChange={on("note")} />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="form-actions" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn" type="submit" disabled={pending}>{pending ? "Enviando…" : <>Enviar para a curadoria <Icon n="right" /></>}</button>
        <button type="button" className="linkbtn" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </form>
  );
}

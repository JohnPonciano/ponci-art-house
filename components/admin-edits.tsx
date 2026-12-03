"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useToast } from "./Toast";
import { Icon } from "./Icon";
import { adminDecideWorkEdit } from "@/app/actions";
import { dateBR } from "@/lib/format";

const img = (p: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/works/${p.replace(/\.jpg$/, "-t.jpg")}`;
const LABEL: [string, string][] = [["title", "Título"], ["year", "Ano"], ["medium", "Técnica"], ["h", "Altura (cm)"], ["w", "Largura (cm)"], ["edition", "Edição"], ["description", "Descrição"], ["image_path", "Foto"], ["original_for_sale", "O que vende"], ["price", "Preço do original"]];

/** Um pedido de edição de obra publicada: antes → depois, aprovar ou recusar com motivo. */
export function WorkEditRow({ e }: { e: any }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [no, setNo] = useState(false); const [reason, setReason] = useState("");
  const w = e.work || {}; const c = e.changes || {};
  const show = (k: string, v: any) => k === "original_for_sale" ? (v === false ? "Só prints" : "Original") : k === "price" ? `R$ ${Number(v || 0).toLocaleString("pt-BR")}` : k === "description" ? (Array.isArray(v) ? v : []).join("\n\n") : k === "edition" ? (v || "Obra única") : String(v ?? "");
  const decide = (ok: boolean) => start(async () => { const r = await adminDecideWorkEdit(e.id, ok, reason); toast(r.ok ? (ok ? "Edição aprovada: a obra já mudou." : "Edição recusada. A artista vê o motivo.") : r.error!); if (r.ok) router.refresh(); });
  return (
    <li className="ig-item" style={{ display: "block" }}>
      <p className="ig-meta"><span className="tag t-open">Edição</span><b>{w.title}</b><span>{w.artist?.display_name} · {w.artist?.member_code}</span><span>{dateBR(e.created_at)}</span>
        {w.slug && <Link className="linkbtn" href={`/colecionador/obras/${w.slug}`}>Ver obra</Link>}</p>
      {e.note && <p className="hint">Recado: “{e.note}”</p>}
      <dl className="ed-diff">{LABEL.filter(([k]) => k in c).map(([k, l]) => (
        <div key={k} style={{ display: "contents" }}><dt>{l}</dt>
          {k === "image_path" ? <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <dd className="old">{w.image_path ? <img src={img(w.image_path)} alt="Foto atual" /> : "—"}</dd>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <dd><img src={img(c.image_path)} alt="Foto nova" /></dd></>
            : <><dd className="old" style={{ whiteSpace: "pre-line" }}>{show(k, w[k])}</dd><dd style={{ whiteSpace: "pre-line" }}>{show(k, c[k])}</dd></>}
        </div>))}</dl>
      <span className="pa-acts">
        <button type="button" className="btn sm" disabled={pending} onClick={() => decide(true)}>Aprovar edição <Icon n="check" /></button>
        {no ? <><input value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="Motivo (a artista vê)" style={{ minWidth: 240 }} />
          <button type="button" className="btn sm ocre" disabled={pending || reason.trim().length < 5} onClick={() => decide(false)}>Recusar</button>
          <button type="button" className="linkbtn" onClick={() => setNo(false)}>Voltar</button></>
          : <button type="button" className="linkbtn" onClick={() => setNo(true)}>Recusar</button>}
      </span>
    </li>
  );
}

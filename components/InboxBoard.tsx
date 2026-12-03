"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Icon } from "./Icon";
import type { InboxItem } from "@/lib/inbox";

const LEVEL: Record<number, [string, string]> = { 1: ["Urgente", "lv1"], 2: ["Hoje", "lv2"], 3: ["Acompanhar", "lv3"] };
const ago = (d: string) => { const h = (Date.now() - new Date(d).getTime()) / 36e5; return h < 1 ? "agora" : h < 24 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} d`; };

/** Tabela da caixa de entrada: filtro por tipo, por prioridade e busca. */
export function InboxBoard({ items }: { items: InboxItem[] }) {
  const kinds = useMemo(() => [...new Set(items.map((i) => i.kind))], [items]);
  const [k, setK] = useState("Todos"); const [lv, setLv] = useState(0); const [q, setQ] = useState("");
  const list = items.filter((i) => (k === "Todos" || i.kind === k) && (!lv || i.level === lv) && (!q || (i.title + " " + i.detail).toLowerCase().includes(q.toLowerCase())));
  return (
    <section className="crm-card">
      <div className="crm-card-h">
        <div className="crm-tabs" role="tablist" aria-label="Tipo">{["Todos", ...kinds].map((x) => (
          <button key={x} type="button" role="tab" aria-selected={k === x} onClick={() => setK(x)}>{x}<i>{x === "Todos" ? items.length : items.filter((i) => i.kind === x).length}</i></button>))}</div>
        <div className="crm-tools">
          <select value={lv} onChange={(e) => setLv(+e.target.value)} aria-label="Prioridade"><option value={0}>Todas as prioridades</option><option value={1}>Urgente</option><option value={2}>Hoje</option><option value={3}>Acompanhar</option></select>
          <label className="crm-search"><Icon n="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pedido, obra, nome…" /></label>
        </div>
      </div>
      {list.length ? <div className="crm-table-wrap"><table className="crm-table">
        <thead><tr><th>Prioridade</th><th>Tipo</th><th>Item</th><th>Há</th><th aria-label="Ação" /></tr></thead>
        <tbody>{list.map((i) => (
          <tr key={i.key}>
            <td><span className={"crm-pill " + LEVEL[i.level][1]}>{LEVEL[i.level][0]}</span></td>
            <td className="crm-kind">{i.kind}{i.test ? <small> · teste</small> : null}</td>
            <td><b>{i.title}</b><small>{i.detail}</small></td>
            <td className="crm-age">{i.at ? ago(i.at) : "—"}</td>
            <td className="crm-act"><Link href={i.href}>{i.action} <Icon n="right" /></Link></td>
          </tr>))}</tbody>
      </table></div>
        : <p className="crm-empty">{items.length ? "Nada com esses filtros." : "Tudo em dia. Nada esperando por você."}</p>}
    </section>
  );
}

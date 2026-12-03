"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon } from "./Icon";

export type CrmGroup = { label: string; items: { href: string; label: string; icon: string; badge?: number }[] };

export function CrmNav({ groups, email, com }: { groups: CrmGroup[]; email: string; com: string }) {
  const path = usePathname(); const [open, setOpen] = useState(false);
  const all = groups.flatMap((g) => g.items.map((i) => i.href));
  const cur = all.filter((h) => path === h || (h !== "/admin" && path.startsWith(h + "/"))).sort((a, b) => b.length - a.length)[0];
  return (
    <aside className={"crm-side" + (open ? " open" : "")}>
      <div className="crm-brand"><Link href="/admin"><b>PONCI</b><span>CRM</span></Link>
        <button type="button" className="crm-burger" aria-expanded={open} aria-label="Menu" onClick={() => setOpen(!open)}><Icon n={open ? "x" : "menu"} /></button></div>
      <nav aria-label="CRM" onClick={() => setOpen(false)}>{groups.map((g) => (
        <div key={g.label} className="crm-g"><p className="crm-gl">{g.label}</p>
          {g.items.map((i) => <Link key={i.href} href={i.href} className={"crm-link" + (i.href === cur ? " on" : "")} aria-current={i.href === cur ? "page" : undefined}>
            <Icon n={i.icon} /><span>{i.label}</span>{i.badge ? <i className="crm-badge">{i.badge}</i> : null}</Link>)}
        </div>))}</nav>
      <div className="crm-me"><span className="crm-av" aria-hidden="true">A</span><span><b>Admin</b><small>{email}</small></span></div>
    </aside>
  );
}

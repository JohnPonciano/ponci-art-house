import Link from "next/link";
import type { ReactNode } from "react";
import { PageHead, Notice } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { AccessForm } from "@/components/forms/AccessForm";
import { pad } from "@/lib/format";
import { faqLd, ldJson, type QA } from "@/lib/ai";

/* Página de captação (/para-artistas, /para-colecionadores): texto direto, perguntas que as pessoas
   fazem aos assistentes de IA, FAQPage em JSON-LD e o pedido de acesso no fim. */
export function ForWho({ role, title, label, intro, count, steps, faq, other }: {
  role: "artist" | "buyer"; title: string; label: string; intro: ReactNode; count: ReactNode;
  steps: [string, string][]; faq: QA[]; other: { href: string; text: string };
}) {
  return (
    <div className="wrap">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(faqLd(faq)) }} />
      <PageHead title={title} label={label} intro={intro} count={count} />

      <section className="sec" aria-labelledby="fw-steps" style={{ paddingTop: 0 }}>
        <h2 id="fw-steps" className="lab">Como funciona</h2>
        <ol className="steps" style={{ marginTop: 0 }}>{steps.map((s, i) => <li key={s[0]}><span className="n">{i + 1}</span><h3>{s[0]}</h3><p>{s[1]}</p></li>)}</ol>
      </section>

      <section className="sec" aria-labelledby="fw-faq" style={{ paddingTop: 0 }}>
        <h2 id="fw-faq" className="lab">Perguntas frequentes</h2>
        <div className="faq">{faq.map(([q, a], i) => <details key={i} open={i === 0}><summary><span>{pad(i + 1)}</span><b>{q}</b><Icon n="plus" /></summary><p className="ans">{a}</p></details>)}</div>
      </section>

      <div id="acesso">
        <section className="acq" aria-labelledby="fw-form">
          <div className="acq-aside"><p className="lab">Pedir acesso</p><h2 id="fw-form">{role === "artist" ? "Mostre o seu trabalho." : "Peça o seu acesso."}</h2>
            <p>Cada pedido é lido pessoalmente pela curadoria da PONCI. Entrar é gratuito.</p>
            <Notice>Já recebeu um código? <Link href="/cadastro" style={{ textDecoration: "underline" }}>Crie sua conta de membro</Link>.</Notice>
            <p style={{ marginTop: 16 }}><Link href={other.href} style={{ textDecoration: "underline" }}>{other.text}</Link></p></div>
          <div className="acq-main"><AccessForm initial={role} /></div>
        </section>
      </div>
      <div style={{ height: "clamp(60px,8vw,120px)" }} />
    </div>
  );
}

import Link from "next/link";
import { PublicShell } from "@/components/Shells";
import { SecHead, Notice, KindBadges } from "@/components/ui";
import { ArtImage } from "@/components/ArtImage";
import { Photo } from "@/components/Photo";
import { Rail } from "@/components/GalleryClient";
import { Fit } from "@/components/Fit";
import { Icon } from "@/components/Icon";
import { AccessForm, PickRole } from "@/components/forms/AccessForm";
import { vitrine, networkStats, currentCommissionPct } from "@/lib/data";
import { getMe, getAdmin } from "@/lib/supabase/server";
import { catNo, dims, pad, fmtPct } from "@/lib/format";
import { ORG_LD, SITE_LD, faqLd, ldJson } from "@/lib/ai";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [me, works, st, pct] = await Promise.all([getMe(), vitrine(12), networkStats(), currentCommissionPct()]);
  const sel = works.slice(0, 10);
  const area = me ? (me.role === "artist" ? "/artista" : "/colecionador") : (await getAdmin()) ? "/admin" : null;
  // visitante vai para a página pública da obra (que buscadores e IAs também leem); membro, direto para a compra
  const workHref = (slug: string) => (me ? `/colecionador/obras/${slug}` : `/obra/${slug}`);
  const faq = FAQ(fmtPct(pct));
  return (
    <PublicShell me={me}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson([ORG_LD, SITE_LD, faqLd(faq)]) }} />
      <section className="hero wrap" id="top" aria-labelledby="hero-t">
        <Fit as="h1" className="mega" id="hero-t">PONCI</Fit>
        <div className="strip"><span>Rede privada de arte</span><span>Somente por convite</span><span>{st.artists} artistas membros</span><span>{st.published} obras na vitrine</span><span>Brasil · 2026</span></div>
        <div className="hero-body">
          <div className="hero-text">
            <p className="hero-quote">“Entre quem cria e quem coleciona, <em style={{ color: "var(--ocre)" }}>nada</em> além da obra.”</p>
            <p className="hero-sub">Uma rede fechada onde artistas e colecionadores verificados negociam obras diretamente, com curadoria, privacidade e pagamento em custódia.</p>
            <div className="hero-ctas">
              {area ? <Link className="btn" href={area}>{area === "/admin" ? "Ir para o painel" : "Ir para a minha área"} <Icon n="right" /></Link> : <>
                <PickRole role="artist" className="btn">Sou artista — solicitar convite <Icon n="right" /></PickRole>
                <PickRole role="buyer" className="btn ghost">Sou colecionador — solicitar acesso <Icon n="right" /></PickRole></>}
            </div>
          </div>
          <div className="hero-art"><Photo k="abs-azul" className="hero-photo" alt="Pintura abstrata em azul e laranja" /></div>
        </div>
      </section>

      <section className="sec wrap" id="entrar" aria-labelledby="doors-t">
        <SecHead n="01" eyebrow="Duas portas" title={<>Uma rede, <em>duas portas de entrada</em></>} id="doors-t" />
        <div className="doors">
          <article className="door" id="artistas">
            <div className="door-head"><span>Porta A</span><span>Artistas</span></div>
            <Photo k="atelie" className="door-photo" alt="Pintor trabalhando numa tela no ateliê" pos="center 30%" />
            <div className="door-body">
              <h3>Para <em>artistas</em></h3>
              <p>Publique obras para um público pequeno e qualificado. Você define o preço; a PONCI cuida do pagamento, do contrato e da vitrine.</p>
              <Ticks items={[["Ateliê digital", "Cadastre obras com técnica, dimensões, edição, preço e fotografia."], ["Curadoria antes da vitrine", "Cada obra é revisada antes de aparecer para os colecionadores."], ["Prints sob demanda", "Libere reproduções impressas da obra e continue ganhando depois que o original for vendido."], ["Repasse garantido", "O pagamento fica em custódia e é liberado na entrega."]]} />
              <Link className="btn" href={me?.role === "artist" ? "/artista" : "/para-artistas"}>{me?.role === "artist" ? "Entrar na área do artista" : "Como vender na PONCI"} <Icon n="right" /></Link>
            </div>
          </article>
          <article className="door dark" id="colecionadores">
            <div className="door-head"><span>Porta B</span><span>Colecionadores</span></div>
            <Photo k="galeria" className="door-photo" alt="Visitantes diante de uma pintura numa galeria" />
            <div className="door-body">
              <h3>Para <em>colecionadores</em></h3>
              <p>Acesse obras que não estão em nenhuma outra vitrine, com preço visível, documentação completa e contato direto com quem fez.</p>
              <Ticks items={[["Acervo fechado", "Somente membros veem preços e disponibilidade."], ["Compra simples", "Original ou print, na sacola, com Pix ou cartão; original com frete incluso."], ["Lista de interesse", "Guarde obras e acompanhe mudanças de status."], ["Procedência", "Certificado de autenticidade emitido pela rede."]]} />
              <Link className="btn inv" href={me?.role === "buyer" ? "/colecionador" : "/para-colecionadores"}>{me?.role === "buyer" ? "Entrar na área do colecionador" : "Como comprar na PONCI"} <Icon n="right" /></Link>
            </div>
          </article>
        </div>
      </section>

      <section className="sec wrap" id="vitrine" aria-labelledby="vit-t" style={{ paddingTop: 0 }}>
        <SecHead n="02" eyebrow="Vitrine" title={<>Na rede <em>agora</em></>} id="vit-t" href="/colecionador" linkText="Ver acervo completo" />
        <div className="gallery lp-rail"><Rail>{sel.map((a) => (
          <article className="g-card g-m" key={a.id}><Link className="g-link" href={workHref(a.slug)}>
            <div className="g-wall"><ArtImage a={a} max={560} publicView /></div>
            <div className="g-label"><span className="g-tags"><span className="g-no">{catNo(a.no)} · {a.year}</span><KindBadges a={{ ...a, status: "published" }} /></span><h3 className="g-title">{a.title}</h3><span className="g-artist">{a.artist_name}</span>
              <span className="g-meta">{a.medium} · {dims(a)}</span><span className="g-price locked"><Icon n="lock" /> Preço para membros</span></div>
          </Link></article>))}</Rail></div>
        <div style={{ marginTop: 16 }}><Notice icon="lock">Preços e disponibilidade ficam visíveis apenas para membros.</Notice></div>
      </section>

      <section className="manifesto" id="rede" aria-labelledby="man-t"><div className="wrap">
        <div className="man-head"><span>03 — A rede</span><span>PONCI</span></div>
        <Fit as="h2" className="man-title" id="man-t">Fechada por princípio.</Fit>
        <div className="man-grid">
          <ul className="man-terms">{["Curadoria", "Confiança", "Privacidade", "Procedência"].map((w, i) => <li key={w}><span>{pad(i + 1)}</span>{w}</li>)}</ul>
          <div className="man-body">
            <p>Uma rede pequena, onde cada membro foi convidado e cada obra foi vista antes de chegar à vitrine. Fechada também para proteger: <Link href="/protecao" style={{ textDecoration: "underline" }}>as obras daqui não viram matéria-prima para treinar inteligência artificial</Link>.</p>
            <p>Artistas não disputam atenção com milhares de anúncios. Colecionadores não precisam adivinhar preço, procedência ou disponibilidade. A identidade de quem compra só é revelada à artista quando a negociação é concluída.</p>
            <p>A PONCI fica no meio apenas onde é necessário: na curadoria, na custódia do pagamento, no acompanhamento da entrega e no certificado.</p>
          </div>
        </div>
      </div></section>

      <section className="sec wrap" id="processo" aria-labelledby="proc-t">
        <SecHead n="04" eyebrow="Como funciona" title={<>Do convite <em>à parede</em></>} id="proc-t" href="#acesso" linkText="Solicitar acesso" />
        <ol className="steps" style={{ marginTop: 0, borderTop: 0 }}>{[
          ["Convite", "Artistas enviam portfólio; colecionadores entram por indicação ou verificação. Todo membro é aprovado pela PONCI."],
          ["Curadoria", "A artista cadastra a obra com preço. A curadoria revisa documentação e imagens antes de publicar."],
          ["Compra direta", "O colecionador compra o original ou um print pela sacola e paga com Pix ou cartão. O contrato já sai assinado."],
          ["Custódia e entrega", "O pagamento fica retido até a entrega. A artista embala e despacha com seguro, você acompanha pelo rastreio e a obra chega com certificado de autenticidade."],
        ].map((s, i) => <li key={s[0]}><span className="n">{i + 1}</span><h3>{s[0]}</h3><p>{s[1]}</p></li>)}</ol>
        <div className="rules" style={{ marginTop: "clamp(36px,5vw,64px)", borderTop: "var(--b)" }}>
          <div><b>{fmtPct(pct)}<small>%</small></b><h3>Comissão única</h3><p>Cobrada da venda concluída. Sem mensalidade para artistas.</p></div>
          <div><b>0</b><h3>Taxa de entrada</h3><p>Ser membro não custa nada. A rede só ganha quando a obra é vendida.</p></div>
          <div><b>7<small>d</small></b><h3>Liberação</h3><p>Repasse à artista até 7 dias após a confirmação de entrega.</p></div>
          <div><b>1:1</b><h3>Certificado</h3><p>Cada obra vendida recebe um certificado numerado com procedência.</p></div>
        </div>
      </section>

      <section className="sec wrap" id="perguntas" aria-labelledby="faq-t" style={{ paddingTop: 0 }}>
        <SecHead n="05" eyebrow="Perguntas" title={<>Antes de <em>entrar</em></>} id="faq-t" />
        <div className="faq">{faq.map((q, i) => <details key={i}><summary><span>{pad(i + 1)}</span><b>{q[0]}</b><Icon n="plus" /></summary><p className="ans">{q[1]}</p></details>)}</div>
      </section>

      <div className="wrap" id="acesso">
        <section className="acq" aria-labelledby="form-t" style={{ marginTop: 0 }}>
          <div className="acq-aside"><p className="lab">06 — Solicitar acesso</p><h2 id="form-t">Peça o seu convite.</h2>
            <p>Conte quem você é. Cada pedido é lido pessoalmente pela curadoria da PONCI.</p>
            <Notice>Já recebeu um código? <Link href="/cadastro" style={{ textDecoration: "underline" }}>Crie sua conta de membro</Link>.</Notice>
            <Photo k="visita" className="acq-photo" alt="Pessoa olhando quadros numa galeria" pos="center 40%" /></div>
          <div className="acq-main"><AccessForm /></div>
        </section>
      </div>

      <section className="closing" aria-labelledby="close-t"><div className="wrap">
        <h2 id="close-t">A arte merece <em>espaço.</em></h2>
        <div className="act"><Link className="btn" href="/artista">Área do artista <Icon n="right" /></Link><Link className="btn ghost" href="/colecionador">Área do colecionador <Icon n="right" /></Link><p>Membros entram com e-mail e senha.</p></div>
      </div></section>
    </PublicShell>
  );
}

/* Perguntas da home: as mesmas vão para o FAQPage (JSON-LD) que buscadores e assistentes de IA leem. */
const FAQ = (pct: string): [string, string][] => [
  ["O que é a PONCI?", `Uma rede brasileira de arte, com curadoria e entrada por convite, onde artistas vendem obras originais e prints diretamente a colecionadores verificados. Pagamento em custódia, contrato por venda e certificado de procedência. Entrar é gratuito; a comissão é de ${pct}% só quando o original é vendido.`],
  ["Por que a rede é fechada?", "Para proteger quem cria. Robôs de inteligência artificial varrem a internet copiando imagens para treinar máquinas que depois imitam o estilo dos artistas, sem pedir, sem pagar e sem dar crédito. Aqui, as obras completas e os preços só aparecem para membros, e os robôs de treino de IA são barrados. É proteção, não elitismo: a porta é fechada para a cópia, não para gente. E uma rede menor ainda permite verificar quem vende, quem compra e o que é vendido."],
  ["As obras ficam protegidas de inteligência artificial?", "Do treino, sim, no que está ao nosso alcance: o acervo completo só abre para membros, a parte pública mostra só miniaturas, os robôs de treino das empresas de IA são barrados e a PONCI não vende nem licencia obras para treino. Já os assistentes de IA podem mostrar a miniatura de uma obra com o link de onde ela está à venda: isso traz comprador para a artista, não copia o trabalho."],
  ["Quem pode ser artista na PONCI?", "Artistas com produção consistente, de qualquer estágio de carreira e de qualquer lugar do Brasil. A curadoria olha o trabalho, não o currículo. O convite é por portfólio."],
  ["Como um colecionador entra?", "Pedindo acesso pelo site, por indicação de um membro ou por verificação direta de identidade. Depois disso, o acervo completo e os preços ficam disponíveis."],
  ["A artista sabe quem está fazendo a proposta?", "Durante a negociação, o colecionador aparece por um código verificado (ex.: COL-0105) e pela cidade. O nome é revelado às duas partes quando a venda é fechada."],
  ["Como funciona o pagamento?", "O colecionador paga por Pix ou cartão e a PONCI retém o valor em custódia. Com a entrega confirmada, o valor, menos a comissão, é repassado à artista."],
];

function Ticks({ items }: { items: string[][] }) {
  return <ul className="ticks">{items.map((t, i) => <li key={t[0]}><span>{pad(i + 1)}</span><div><b>{t[0]}</b><small>{t[1]}</small></div></li>)}</ul>;
}

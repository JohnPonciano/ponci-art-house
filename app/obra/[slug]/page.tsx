import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicShell } from "@/components/Shells";
import { Notice } from "@/components/ui";
import { ArtImage } from "@/components/ArtImage";
import { Icon } from "@/components/Icon";
import { getMe } from "@/lib/supabase/server";
import { publicWork } from "@/lib/data";
import { CAT, catNo, dims } from "@/lib/format";
import { ORIGIN, ldJson, workLd } from "@/lib/ai";

/* Página aberta da obra: o que buscadores e assistentes de IA leem, mostram e indicam.
   Miniatura (nunca a foto grande), crédito da artista e o caminho para comprar. Preço só para membros. */

export const dynamic = "force-dynamic";

/** Miniatura pública (-t.jpg) gerada no envio; sem ela, a página mostra a composição ilustrativa. */
function thumbUrl(path: string | null): string | null {
  if (!path || path.startsWith("/") || !/^[^/]+\/((diario|obras-gen)\/)?[^/]+\.jpg$/.test(path) || path.endsWith("-t.jpg")) return null;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/works/${path.replace(/\.jpg$/, "-t.jpg")}`;
}

const sentence = (w: NonNullable<Awaited<ReturnType<typeof publicWork>>>) =>
  `${w.title} (${w.year}), de ${w.artist_name}${w.artist_city ? `, ${w.artist_city}` : ""}. ${w.medium}, ${dims(w)}.` +
  (w.original_for_sale ? " Original à venda" : "") + (w.has_prints ? (w.original_for_sale ? " e prints sob demanda" : " Prints sob demanda") : "") +
  (w.original_for_sale || w.has_prints ? " na PONCI, rede brasileira de arte com curadoria." : " Na PONCI, rede brasileira de arte com curadoria.");

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const w = await publicWork((await params).slug);
  if (!w) return { title: "Obra" };
  const img = thumbUrl(w.image_path);
  const url = `${ORIGIN}/obra/${w.slug}`;
  return {
    title: `${w.title}, ${w.artist_name}`,
    description: sentence(w),
    alternates: { canonical: url },
    // a página pode ser indexada e citada; a imagem não deve ir para geradores de imagem
    robots: "index, follow, noimageai",
    openGraph: { type: "article", url, title: `${w.title} — ${w.artist_name}`, description: sentence(w), siteName: "PONCI", locale: "pt_BR", ...(img ? { images: [{ url: img }] } : {}) },
  };
}

export default async function ObraPublica({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [w, me] = await Promise.all([publicWork(slug), getMe()]);
  if (!w) notFound();
  const memberHref = `/colecionador/obras/${w.slug}`;
  const loginHref = `/entrar?perfil=colecionador&next=${encodeURIComponent(memberHref)}`;
  const img = thumbUrl(w.image_path);
  const offers = [w.original_for_sale && "Obra original", w.has_prints && "Prints sob demanda (pôster, quadro com moldura, fine art)"].filter(Boolean) as string[];
  return (
    <PublicShell me={me}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(workLd(w, img, CAT[w.cat] || "Obra de arte")) }} />
      <div className="wrap" style={{ paddingTop: "clamp(28px,4vw,56px)", paddingBottom: "clamp(60px,8vw,120px)" }}>
        <p className="lab"><Link href="/">PONCI</Link> · Obra {catNo(w.no)}</p>
        <div className="pub-work">
          <figure className="pub-art"><ArtImage a={w} max={640} publicView /></figure>
          <div className="pub-info">
            <h1 className="pub-title">{w.title}</h1>
            <p className="pub-artist">{w.artist_name}{w.artist_city ? <span> · {w.artist_city}</span> : null}</p>
            <dl className="pub-meta">
              <div><dt>Ano</dt><dd>{w.year}</dd></div>
              <div><dt>Categoria</dt><dd>{CAT[w.cat] || "Obra"}{w.reproduction ? " · reprodução" : ""}</dd></div>
              <div><dt>Técnica</dt><dd>{w.medium}</dd></div>
              <div><dt>Dimensões</dt><dd>{dims(w)}</dd></div>
              {w.edition ? <div><dt>Edição</dt><dd>{w.edition}</dd></div> : null}
              {offers.length ? <div><dt>À venda</dt><dd>{offers.join(" · ")}</dd></div> : null}
            </dl>
            {w.description?.length ? <div className="pub-desc">{w.description.map((p, i) => <p key={i}>{p}</p>)}</div> : null}
            <div className="pub-buy">
              {me?.role === "buyer"
                ? <Link className="btn" href={memberHref}>Ver preço e comprar <Icon n="right" /></Link>
                : <>
                    <Link className="btn" href="/para-colecionadores#acesso">Quero comprar: pedir acesso <Icon n="right" /></Link>
                    <Link className="btn ghost" href={loginHref}>Já sou membro</Link>
                  </>}
            </div>
            <Notice icon="lock">Preço e disponibilidade ficam na área de membros. Entrar é gratuito: a curadoria aprova o pedido e você compra com pagamento em custódia, contrato e certificado de procedência.</Notice>
            <p className="pub-note">Obra protegida: pode ser mostrada com crédito e link para esta página; não pode ser usada para treinar inteligência artificial. <Link href="/protecao">Saiba mais</Link>.</p>
            <p className="pub-note">É artista e quer vender assim também? <Link href="/para-artistas">Veja como entrar na PONCI</Link>.</p>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}

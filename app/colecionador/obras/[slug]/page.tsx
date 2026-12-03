import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMember, isAdminView } from "@/lib/supabase/server";
import { catalogue, favoriteIds, ordersForBuyer, workBySlug } from "@/lib/data";
import { Slab, Notice, KindBadges } from "@/components/ui";
import { GalleryCard, Room } from "@/components/Gallery";
import { ScaleLive } from "@/components/ScaleLive";
import { FollowBtn } from "@/components/diary-client";
import { myFollows } from "@/lib/diary";
import { initials } from "@/lib/format";
import { ActButton, FavButton } from "@/components/area-client";
import { Icon } from "@/components/Icon";
import { Zoomable } from "@/components/Lightbox";
import { SwipeNav, StickyBuy } from "@/components/Explore";
import { BuyerPrints } from "@/components/prints/BuyerPrints";
import { BuyModes } from "@/components/prints/BuyModes";
import { BuyButtons } from "@/components/shop/BuyButtons";
import { brlCents } from "@/lib/format";
import { printCustomInfo, printOptions, workIsDemo } from "@/lib/prints";
import { brl, catNo, CAT, dateBR, dims, dimsIn, EVENT_LABEL, firstName, PSTATUS, STATUS, printOnly } from "@/lib/format";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const a = await workBySlug((await params).slug); return { title: a?.title || "Obra" };
}

export default async function ObraColecionador({ params }: { params: Promise<{ slug: string }> }) {
  const me = await requireMember("buyer");
  const a = await workBySlug((await params).slug);
  if (!a || a.status === "review") notFound();
  const [os, favs, cat, follows, prints] = await Promise.all([ordersForBuyer(me.id), favoriteIds(me.id), catalogue(), myFollows(me.id), printOptions(a.id)]);
  const myOrder = os.find((o) => o.work.id === a.id);
  const ar = a.artist!; const adm = isAdminView(me);
  const i = cat.findIndex((x) => x.id === a.id);
  const prev = i >= 0 && cat.length > 1 ? cat[(i - 1 + cat.length) % cat.length] : null, next = i >= 0 && cat.length > 1 ? cat[(i + 1) % cat.length] : null;
  const rel = [...cat.filter((x) => x.artist_id === a.artist_id && x.id !== a.id), ...cat.filter((x) => x.artist_id !== a.artist_id && x.cat === a.cat && x.id !== a.id)].slice(0, 8);
  const demoWork = prints.length ? await workIsDemo(a.id) : false;
  const canBuyPrint = !demoWork || me.email.endsWith("@demo.ponci.art");
  const custom = prints.length && canBuyPrint && !adm && me.role === "buyer" ? await printCustomInfo(a.id) : null;
  const po = printOnly(a);
  const originalBuy = po ? (adm ? <div className="d-buy"><p className="ob-price">Só print<small>O original não está à venda</small></p><Notice icon="shield">Você está vendo como admin.</Notice></div>
    : <div className="d-buy"><p className="ob-price">Só print<small>O original não está à venda</small></p><Notice>Os prints desta obra ainda estão sendo preparados. Salve nos favoritos pra ver quando chegarem.</Notice></div>) : (<>
          {adm ? <div className="d-buy"><p className="ob-price">{printOnly(a) ? (prints.length ? `a partir de ${brlCents(Math.min(...prints.map((x) => x.price_cents)))}` : "Só print") : brl(a.price)}<small>{printOnly(a) ? "Só print" : STATUS[a.status][0]}</small></p><Notice icon="shield">Você está vendo como admin. Compras e favoritos ficam com os membros.</Notice><a className="btn ghost" href={`/admin/curadoria`}>Abrir na curadoria <Icon n="right" /></a></div>
            : myOrder ? <div className="d-buy"><span className="price">{brl(myOrder.amount)}<small>Reservada para você · {myOrder.ref}</small></span><Link className="btn" href="/colecionador/aquisicoes">Acompanhar aquisição <Icon n="right" /></Link></div>
            : a.status !== "published" ? <div className="d-buy"><span className="price">{brl(a.price)}<small>{a.status === "sold" ? "Vendida" : "Comprada por outro membro"}</small></span><Notice>{a.status === "sold" ? "O original já foi para a casa de alguém." : "Se o pagamento não sair em 3 dias, ela volta pra galeria. Salve nos favoritos pra ver."}</Notice></div>
            : <>
              <StickyBuy price={brl(a.price)} label="Comprar" />
              <div className="d-buy" id="comprar">
                <p className="ob-price">{brl(a.price)}<small>Obra original · peça única · frete grátis</small></p>
                <BuyButtons kind="original" work={a.id} price={brl(a.price)} title={a.title} />
                <p className="hint">Depois da compra, você tem 3 dias para pagar; a obra fica guardada pra você.</p>
              </div>
              <p className="frete hint"><Icon n="truck" /> <span><b>Frete grátis.</b> A artista embala e envia com seguro, com rastreio.</span></p>
            </>}
  </>);
  return (
    <div className="wrap gallery">
      <Link className="backlink" href="/colecionador"><Icon n="left" />Acervo</Link>
      <nav className="crumbs" aria-label="Trilha"><Link href="/colecionador">Acervo</Link><span aria-hidden="true">/</span><Link href={`/colecionador/artistas/${ar.member_code}`}>{ar.display_name}</Link><span aria-hidden="true">/</span><span aria-current="page">{a.title}</span></nav>
      <article className="detail">
        <div className="detail-media"><SwipeNav prev={prev ? `/colecionador/obras/${prev.slug}` : undefined} next={next ? `/colecionador/obras/${next.slug}` : undefined}>
          <Zoomable a={a} caption={`${a.title} · ${ar.display_name} · ${a.year}`}><Slab a={a} label={po ? "Prints à venda" : a.status === "published" ? "Disponível na rede" : STATUS[a.status][0]} /></Zoomable></SwipeNav></div>
        <div className="detail-info ob">
          <div className="d-no"><span className="g-tags"><span>{catNo(a.no)} · {CAT[a.cat]}</span><KindBadges a={{ ...a, prints: prints.length > 0 }} /></span>{!adm && <FavButton variant="link" workId={a.id} on={favs.includes(a.id)} title={a.title} />}</div>
          <header className="ob-head">
            <h1 className="d-title">{a.title}</h1>
            <p className="ob-by"><Link href={`/colecionador/artistas/${ar.member_code}`}>{ar.display_name}</Link>, {a.year}</p>
            <p className="ob-line">{a.medium} · {dims(a)}</p>
            <p className="ob-prices">{!po && <span><span className="tag t-orig">Original</span> {a.status === "published" ? brl(a.price) : a.status === "sold" ? "vendido" : "reservado"}</span>}
              {prints.length > 0 && <span><span className="tag t-print">Print</span> a partir de {brlCents(Math.min(...prints.map((x) => x.price_cents)))}</span>}</p>
          </header>
          <section className="ob-buy" aria-label="Aquisição">
          {prints.length > 0 && !adm && po ? <BuyerPrints options={prints} artist={ar.display_name} workId={a.id} art={a} demo={demoWork} canBuy={canBuyPrint} custom={custom} />
          : prints.length > 0 && !adm ? <BuyModes original={originalBuy} print={<BuyerPrints options={prints} artist={ar.display_name} workId={a.id} art={a} demo={demoWork} canBuy={canBuyPrint} custom={custom} />}
            initial={a.status === "published" || myOrder ? "original" : "print"}
            originalLabel={myOrder ? "Reservada para você" : a.status === "published" ? `Peça única · ${brl(a.price)}` : a.status === "sold" ? "Vendida" : "Reservada"}
            printLabel={`A partir de ${brlCents(Math.min(...prints.map((x) => x.price_cents)))}`} /> : originalBuy}
            <ul className="ob-trust">
              <li><Icon n="lock" /><span><b>Pagamento em custódia</b>O valor só é repassado à artista depois da entrega.</span></li>
              <li><Icon n="shield" /><span><b>Certificado PONCI</b>Autenticidade e procedência registradas na rede.</span></li>
              <li><Icon n="swap" /><span><b>7 dias para desistir</b>Depois de receber a obra, conforme o CDC.</span></li>
            </ul>
          </section>
          {a.description?.length > 0 && <div className="d-desc">{a.description.map((p, k) => <p key={k}>{p}</p>)}</div>}
          <section className="ob-label" aria-label="Ficha técnica">
            <p className="lab">Ficha técnica</p>
            <dl className="spec">
              <dt>Ano</dt><dd>{a.year}</dd><dt>Técnica</dt><dd>{a.medium}</dd>
              <dt>Dimensões</dt><dd>{dims(a)}<small>{dimsIn(a)}</small></dd>
              <dt>Edição</dt><dd>{a.edition || (a.reproduction ? "Reprodução" : "Obra única")}{a.reproduction && <small>Reprodução, não é a obra original</small>}{po && <small>Original fora de venda: só prints</small>}</dd>
              <dt>Procedência</dt><dd>Direto do ateliê<small>{ar.city}</small></dd>
            </dl>
          </section>
          <section className="ob-scale" aria-label="Em escala">
            <p className="lab">Em escala</p>
            <ScaleLive a={a} />
          </section>
          <section className="ob-artist" aria-label="Sobre a artista">
            <span className="ob-av" aria-hidden="true">{initials(ar.display_name)}</span>
            <div><p className="lab">Sobre a artista</p><h2>{ar.display_name}</h2><p className="ob-line">{ar.practice} · {ar.city}</p>
              {ar.bio && <p className="ob-bio">{ar.bio}</p>}
              <div className="ob-artist-acts">{!adm && <FollowBtn artistId={ar.id} on={follows.has(ar.id)} compact />}<Link className="linkbtn" href={`/colecionador/artistas/${ar.member_code}`}>Perfil e outras obras</Link></div></div>
          </section>
        </div>
      </article>
      {prev && next && <nav className="pager" aria-label="Acervo">
        <Link href={`/colecionador/obras/${prev.slug}`}><span><Icon n="left" /> Anterior</span><strong>{prev.title}</strong></Link>
        <Link href={`/colecionador/obras/${next.slug}`}><span>Próxima <Icon n="right" /></span><strong>{next.title}</strong></Link></nav>}
      {rel.length > 0 && <Room n="Continue olhando" title={<>Outras <em>obras</em></>} href="/colecionador" linkText="Voltar ao acervo">{rel.map((x) => <GalleryCard key={x.id} a={x} fav={adm ? undefined : favs.includes(x.id)} />)}</Room>}
      <div style={{ height: "clamp(56px,8vw,120px)" }} />
    </div>
  );
}

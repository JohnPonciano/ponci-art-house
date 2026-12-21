import Link from "next/link";
import { rnCtx } from "@/lib/rn";
import { feed, myLikes, myFollows, suggestedArtists, TOPICS, type Topic } from "@/lib/diary";
import { PeopleList } from "@/components/rn/People";
import { InfiniteNotes } from "@/components/rn/client";
import { Stories } from "@/components/rn/Stories";

export const metadata = { title: "Descobrir" };

export default async function Descobrir({ searchParams }: { searchParams: Promise<{ aba?: string; t?: string; antes?: string }> }) {
  const { me, base, isAdmin } = await rnCtx(); const sp = await searchParams;
  const seguindo = sp.aba === "seguindo"; const topic = (sp.t && sp.t in TOPICS ? sp.t : null) as Topic | null;
  const [f, likes, follows] = await Promise.all([feed(me.id, seguindo ? "seguindo" : "tudo", topic, sp.antes, undefined, 14), myLikes(me.id), myFollows(me.id)]);
  // "Seguindo" sem ninguém: em vez de um beco sem saída, artistas para seguir ali mesmo
  // (continua aparecendo enquanto a pessoa segue poucas, para dar para seguir várias de uma vez)
  const sugest = seguindo && follows.size < 5 && !isAdmin ? await suggestedArtists(me.id, follows.size ? 5 : 8) : [];
  const q = (o: Record<string, string | undefined>) => { const u = new URLSearchParams(); const v = { aba: seguindo ? "seguindo" : undefined, t: topic || undefined, ...o };
    Object.entries(v).forEach(([k, x]) => x && u.set(k, x)); const s = u.toString(); return (base || "/") + (s ? "?" + s : ""); };
  return (
    <div className="rn-wrap ig-feed">
      <h1 className="sr-only">Comunidade PONCI: descobrir</h1>
      {!topic && <Stories base={base} me={me as any} />}
      <nav className="rn-feedtabs" aria-label="Feed">
        <Link href={q({ aba: undefined })} aria-current={!seguindo ? "page" : undefined}>Descobrir</Link>
        <Link href={q({ aba: "seguindo" })} aria-current={seguindo ? "page" : undefined}>Seguindo</Link>
      </nav>
      <nav className="rn-chips" aria-label="Espaços">
        <Link href={q({ t: undefined })} aria-current={!topic ? "true" : undefined}>Para você</Link>
        {(Object.keys(TOPICS) as Topic[]).map((t) => <Link key={t} href={q({ t })} aria-current={topic === t ? "true" : undefined}>{TOPICS[t][0]}</Link>)}
      </nav>
      {topic && <p className="rn-space">{TOPICS[topic][1]}</p>}
      {seguindo && follows.size === 0 && <div className="rn-empty"><b>Siga artistas para montar seu feed.</b><span>As notas de quem você segue aparecem aqui, em ordem de publicação.</span></div>}
      {sugest.length > 0 && <section className="rn-suggest" aria-label="Artistas para seguir"><h2 className="rn-h2 rn-pad">Artistas para seguir</h2>
        <PeopleList people={sugest} base={base} follows={follows} canFollow />
        <p className="hint rn-pad">Ou <a href={`${base}/busca`} style={{ textDecoration: "underline" }}>busque pelo nome</a>.</p></section>}
      {f.posts.length ? <InfiniteNotes initial={f.posts} more={f.more} base={base} liked={f.posts.filter((p) => likes.has(p.id)).map((p) => p.id)} mode={seguindo ? "seguindo" : "tudo"} topic={topic} />
        : !(seguindo && follows.size === 0) && <div className="rn-empty"><b>Nada por aqui ainda.</b><span>Que tal publicar a primeira nota deste espaço?</span><Link className="btn sm" href={`${base}/novo${topic ? `?t=${topic}` : ""}`}>Publicar</Link></div>}
    </div>
  );
}

"use client";
import { Children, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Icon } from "../Icon";
import { useToast } from "../Toast";
import { createClient } from "@/lib/supabase/client";
import * as D from "@/app/diary-actions";
import { TOPICS, POSTABLE, type Topic, type Post } from "@/lib/community";
import { NoteCard, noteHeight } from "./Notes";

/** Grade em cascata (masonry) com ordem da esquerda para a direita, como no RedNote. */
export function Masonry({ children, heights }: { children: ReactNode; heights: number[] }) {
  const [cols, setCols] = useState(2);
  useEffect(() => {
    const f = () => setCols(innerWidth >= 1500 ? 5 : innerWidth >= 1120 ? 4 : innerWidth >= 760 ? 3 : 2);
    f(); addEventListener("resize", f); return () => removeEventListener("resize", f);
  }, []);
  const items = Children.toArray(children); const out: ReactNode[][] = Array.from({ length: cols }, () => []); const h = Array(cols).fill(0);
  items.forEach((it, i) => { const k = h.indexOf(Math.min(...h)); out[k].push(it); h[k] += heights[i] ?? 1.3; });
  return <div className="rn-grid" style={{ ["--cols" as any]: cols }}>{out.map((c, i) => <div key={i} className="rn-col">{c}</div>)}</div>;
}

/** Coração pequeno do card e grande da nota, com resposta imediata. */
export function Heart({ postId, on, count, big }: { postId: string; on: boolean; count: number; big?: boolean }) {
  const toast = useToast(); const [s, setS] = useState({ on, count }); const [pending, start] = useTransition();
  const cur = useRef(s); cur.current = s;
  useEffect(() => setS({ on, count }), [on, count]);
  const set = (want: boolean) => {
    const old = cur.current; if (old.on === want) return;
    const n = { on: want, count: old.count + (want ? 1 : -1) }; setS(n);
    start(async () => { const r = await D.toggleLike(postId, want); if (!r.ok) { setS(old); toast(r.error); } });
  };
  // toque duplo na foto curte (nunca descurte)
  useEffect(() => { if (!big) return; const f = (e: Event) => (e as CustomEvent).detail === postId && set(true); addEventListener("rn:like", f); return () => removeEventListener("rn:like", f); });
  const flip = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); set(!cur.current.on); };
  return <button type="button" className={"rn-heart" + (big ? " big" : "")} aria-pressed={s.on} disabled={pending} onClick={flip} aria-label={s.on ? "Descurtir" : "Curtir"}>
    <Icon n="heart" /><span>{s.count}</span></button>;
}
export function SaveToggle({ postId, on }: { postId: string; on: boolean }) {
  const toast = useToast(); const [s, setS] = useState(on); const [pending, start] = useTransition();
  return <button type="button" className="rn-heart big" aria-pressed={s} disabled={pending} aria-label={s ? "Remover dos salvos" : "Salvar"}
    onClick={() => { const v = !s; setS(v); start(async () => { const r = await D.toggleSave(postId, v); if (!r.ok) { setS(!v); toast(r.error); } else toast(v ? "Salva." : "Removida dos salvos."); }); }}>
    <Icon n="bookmark" /><span>{s ? "Salvo" : "Salvar"}</span></button>;
}
export function ShareBtn({ title }: { title: string }) {
  const toast = useToast(); const [can, setCan] = useState(false); useEffect(() => setCan(!!navigator.share), []);
  return <button type="button" className="rn-heart big" aria-label="Compartilhar" onClick={async () => {
    const url = location.href;
    if (can) { try { await navigator.share({ title, url }); } catch {} } else { await navigator.clipboard.writeText(url); toast("Link copiado. Só membros conseguem abrir."); }
  }}><Icon n="share" /><span>Enviar</span></button>;
}

/** Carrossel da nota com pontos (como no RedNote). */
export function Carousel({ children, count, likeId }: { children: ReactNode; count: number; likeId?: string }) {
  const ref = useRef<HTMLDivElement>(null); const [i, setI] = useState(0); const [burst, setBurst] = useState(0); const last = useRef(0);
  const tap = () => { const t = Date.now(); if (likeId && t - last.current < 300) { dispatchEvent(new CustomEvent("rn:like", { detail: likeId })); setBurst(t); } last.current = t; };
  return (
    <div className="rn-carousel" onClick={tap}>
      {burst > 0 && <span key={burst} className="rn-burst" aria-hidden="true"><Icon n="heart" /></span>}
      <div className="rn-slides" ref={ref} onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / el.clientWidth)); }}>{children}</div>
      {count > 1 && <>
        <div className="rn-dots" aria-hidden="true">{Array.from({ length: count }, (_, k) => <i key={k} className={k === i ? "on" : ""} />)}</div>
        <span className="rn-count">{i + 1}/{count}</span>
        {i > 0 && <button type="button" className="rn-nav l" aria-label="Anterior" onClick={() => ref.current?.scrollBy({ left: -ref.current.clientWidth, behavior: "smooth" })}><Icon n="left" /></button>}
        {i < count - 1 && <button type="button" className="rn-nav r" aria-label="Próxima" onClick={() => ref.current?.scrollBy({ left: ref.current.clientWidth, behavior: "smooth" })}><Icon n="right" /></button>}
      </>}
    </div>
  );
}

/** Leva o foco para o campo de comentário. */
export function CommentPill() {
  return <button type="button" className="rn-pill" onClick={() => { const t = document.querySelector<HTMLTextAreaElement>("#comentar textarea"); t?.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => t?.focus(), 350); }}>
    <Icon n="edit" />Diga algo…</button>;
}

type Shot = { blob: Blob; thumb: Blob; url: string; w: number; h: number };
const toJpeg = (cv: HTMLCanvasElement, q: number) => new Promise<Blob>((r) => cv.toBlob((b) => r(b!), "image/jpeg", q));
/** Publicar uma nota: fotos primeiro, depois título, texto e espaço. */
export function NoteComposer({ userId, role, base, works = [], topic: t0 }: { userId: string; role: "artist" | "buyer" | "admin"; base: string; works?: { id: string; title: string }[]; topic?: Topic | null }) {
  const router = useRouter(); const toast = useToast();
  const [shots, setShots] = useState<Shot[]>([]); const [title, setTitle] = useState(""); const [body, setBody] = useState("");
  const [topic, setTopic] = useState<Topic>(t0 && POSTABLE.includes(t0) ? t0 : role === "artist" ? "processo" : "geral"); const [workId, setWorkId] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [prep, setPrep] = useState(0); const [stage, setStage] = useState(""); const [restored, setRestored] = useState(false);
  // rascunho do texto (título, texto e espaço) fica no aparelho até publicar; fotos não, por tamanho
  const key = `rn-draft-${userId}`; const done = useRef(false);
  useEffect(() => {
    try { const d = JSON.parse(localStorage.getItem(key) || "null");
      if (d && (d.title || d.body)) { setTitle(d.title || ""); setBody(d.body || ""); if (d.topic && POSTABLE.includes(d.topic) && !t0) setTopic(d.topic); setRestored(true); } } catch {}
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    try { if (title.trim() || body.trim()) localStorage.setItem(key, JSON.stringify({ title, body, topic })); else localStorage.removeItem(key); } catch {}
  }, [key, title, body, topic]);
  // sair da página (fechar, recarregar) com fotos ou texto ainda não publicados pede confirmação
  const dirty = shots.length > 0 || !!title.trim() || !!body.trim();
  useEffect(() => {
    if (!dirty) return;
    const f = (e: BeforeUnloadEvent) => { if (!done.current) { e.preventDefault(); e.returnValue = ""; } };
    addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f);
  }, [dirty]);
  const discard = () => { setTitle(""); setBody(""); setRestored(false); try { localStorage.removeItem(key); } catch {} };
  const makeCover = (s: Shot) => setShots((cur) => [s, ...cur.filter((x) => x !== s)]);
  async function add(files: FileList | null) {
    if (!files) return; const list = Array.from(files); const bad: string[] = [];
    // cada foto pronta entra no estado ATUAL (a pessoa pode remover ou trocar a capa enquanto as outras carregam)
    let room = 9 - shots.length;
    setPrep(Math.max(0, Math.min(list.length, room)));
    for (const f of list) {
      if (room <= 0) { toast("Até 9 fotos por nota."); break; }
      if (!/^image\//.test(f.type)) { bad.push(f.name); continue; }
      try {
      const bmp = await createImageBitmap(f); const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await toJpeg(cv, 0.85);
      // miniatura para a grade (lado maior 640 px): carrega rápido no 4G
      const kt = Math.min(1, 640 / Math.max(cv.width, cv.height)); const ct = document.createElement("canvas");
      ct.width = Math.round(cv.width * kt); ct.height = Math.round(cv.height * kt); ct.getContext("2d")!.drawImage(cv, 0, 0, ct.width, ct.height);
      const thumb = await toJpeg(ct, 0.8);
      const shot = { blob, thumb, url: URL.createObjectURL(blob), w: cv.width, h: cv.height }; room--;
      setShots((cur) => (cur.length >= 9 ? (URL.revokeObjectURL(shot.url), cur) : [...cur, shot]));
      } catch { bad.push(f.name); }
    }
    setPrep(0);
    if (bad.length) toast(bad.length === 1 ? `Não deu para abrir “${bad[0]}”. Use uma foto em JPEG, PNG ou WebP.` : `${bad.length} arquivos não abriram. Use fotos em JPEG, PNG ou WebP.`);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    if (!title.trim() && !body.trim() && !shots.length) { setErr("Adicione uma foto ou escreva algo."); return; }
    if (prep) { setErr("Espere as fotos terminarem de carregar."); return; }
    setBusy(true);
    const sb = createClient(); const media: { path: string; w: number; h: number }[] = [];
    for (const [i, s] of shots.entries()) {
      setStage(`Enviando foto ${i + 1} de ${shots.length}…`);
      const id = crypto.randomUUID(), path = `${userId}/diario/${id}.jpg`;
      const [a, b] = await Promise.all([
        sb.storage.from("works").upload(path, s.blob, { contentType: "image/jpeg", cacheControl: "31536000" }),
        sb.storage.from("works").upload(`${userId}/diario/${id}-t.jpg`, s.thumb, { contentType: "image/jpeg", cacheControl: "31536000" }),
      ]);
      if (a.error) { setBusy(false); setStage(""); setErr(`Não deu para enviar a foto ${i + 1}. Confira a conexão e tente de novo. (${a.error.message})`); return; }
      void b;
      media.push({ path, w: s.w, h: s.h });
    }
    setStage("Publicando…");
    const r = await D.createPost(body || title, media, workId || null, topic, title);
    setBusy(false); setStage("");
    if (!r.ok) { setErr(r.error || "Não foi possível publicar."); return; }
    done.current = true; try { localStorage.removeItem(key); } catch {}
    shots.forEach((s) => URL.revokeObjectURL(s.url)); toast("Nota publicada.");
    router.replace(`${base}/p/${r.data}`); router.refresh();
  }
  return (
    <form className="rn-compose" onSubmit={submit} noValidate>
      {restored && <p className="rn-draft" role="status">Rascunho recuperado. <button type="button" className="linkbtn" onClick={discard}>Descartar</button></p>}
      <div className="rn-shots">
        {shots.map((s, i) => (
          <figure key={s.url}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={s.url} alt={`Foto ${i + 1}`} />
            {i === 0 ? <span>Capa</span> : <button type="button" className="rn-mkcover" onClick={() => makeCover(s)} aria-label={`Pôr a foto ${i + 1} como capa`}>capa</button>}
            <button type="button" aria-label={`Remover a foto ${i + 1}`} onClick={() => { URL.revokeObjectURL(s.url); setShots((cur) => cur.filter((x) => x !== s)); }}><Icon n="x" /></button></figure>))}
        {prep > 0 && <div className="rn-add rn-prep" role="status"><span>Preparando {prep > 1 ? `${prep} fotos` : "foto"}…</span></div>}
        {shots.length < 9 && !prep && <label className="rn-add"><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          <Icon n="plus" /><span>{shots.length ? "Mais fotos" : "Fotos"}</span></label>}
      </div>
      <p className="hint">{shots.length > 1 ? "A primeira foto é a capa; toque em “Pôr como capa” para trocar. " : ""}Até 9 fotos. Sem foto, a nota vira um cartão de texto.</p>
      <input className="rn-title" maxLength={90} placeholder="Título da nota" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Título" />
      {title.length > 70 && <p className="rn-count-c" aria-live="polite">{title.length}/90</p>}
      <textarea className="rn-body" rows={6} maxLength={2200} placeholder={role === "artist" ? "Conte o processo, a técnica, a história da obra…" : "Uma pergunta, uma visita, como a obra ficou em casa…"} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Texto" />
      {body.length > 1900 && <p className="rn-count-c" aria-live="polite">{body.length}/2200</p>}
      <p className="lab" style={{ marginTop: 6 }}>Espaço</p>
      <div className="rn-topics" role="radiogroup" aria-label="Espaço">{POSTABLE.map((k) => <button key={k} type="button" role="radio" aria-checked={topic === k} onClick={() => setTopic(k)}>#{TOPICS[k][0]}</button>)}</div>
      {role === "artist" && works.length > 0 && <label className="rn-work"><span className="lab">Ligar a uma obra</span>
        <select value={workId} onChange={(e) => setWorkId(e.target.value)}><option value="">Nenhuma</option>{works.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}</select></label>}
      {err && <p className="err">{err}</p>}
      <div className="rn-compose-foot"><button className="btn" type="submit" disabled={busy || prep > 0}>{busy ? stage || "Publicando…" : <>Publicar nota <Icon n="right" /></>}</button></div>
    </form>
  );
}

/** Feed com rolagem infinita: carrega mais notas quando o fim da grade se aproxima. */
export function InfiniteNotes({ initial, more: more0, base, liked, mode, topic }: { initial: Post[]; more: boolean; base: string; liked: string[]; mode: "tudo" | "seguindo"; topic: Topic | null }) {
  const [posts, setPosts] = useState(initial); const [likes, setLikes] = useState(new Set(liked)); const [more, setMore] = useState(more0); const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sent = useRef<HTMLDivElement>(null);
  useEffect(() => { setPosts(initial); setMore(more0); setLikes(new Set(liked)); setFailed(false); }, [initial, more0, liked]);
  useEffect(() => {
    if (!more || failed || !sent.current) return;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting || busy) return; setBusy(true);
      const last = posts[posts.length - 1];
      // sem conexão (metrô, elevador) a ação falha: guarda o erro e oferece tentar de novo, em vez de parar calada
      const r = await D.loadNotes(mode, topic, last?.created_at).catch(() => ({ ok: false as const, data: undefined }));
      if (r.ok && r.data) { setPosts((p) => [...p, ...r.data!.posts.filter((x) => !p.some((y) => y.id === x.id))]); setMore(r.data.more); setLikes((l) => new Set([...l, ...r.data!.liked])); }
      else setFailed(true);
      setBusy(false);
    }, { rootMargin: "900px 0px" });
    io.observe(sent.current); return () => io.disconnect();
  }, [more, busy, posts, mode, topic, failed]);
  return (
    <>
      <Masonry heights={posts.map(noteHeight)}>{posts.map((p) => <NoteCard key={p.id} p={p} base={base} liked={likes.has(p.id)} />)}</Masonry>
      {more && !failed && <div ref={sent} className="rn-loading" aria-live="polite">{busy ? "Carregando mais notas…" : ""}</div>}
      {more && failed && <div className="rn-loading" role="alert">Não deu para carregar mais notas. <button type="button" className="linkbtn" onClick={() => setFailed(false)}>Tentar de novo</button></div>}
      {!more && posts.length > 8 && <p className="rn-end">Você viu todas as notas por aqui.</p>}
    </>
  );
}

/* Abertura instantânea da nota: o card guarda capa e título; a tela de carregamento mostra isso na hora. */
export type Preview = { id: string; title: string; author: string; line: string; ini: string; buyer: boolean; ratio: number; topic: string; src?: string };
const PREV = new Map<string, Preview>();
export function PreviewLink({ href, className, preview, children }: { href: string; className?: string; preview: Preview; children: ReactNode }) {
  return <Link href={href} prefetch={false} className={className} onClick={(e) => {
    const img = (e.currentTarget as HTMLElement).querySelector("img") as HTMLImageElement | null;
    PREV.set(preview.id, { ...preview, src: img?.classList.contains("ready") ? img.src : undefined });
  }}>{children}</Link>;
}
export function NotePreview() {
  const [p, setP] = useState<Preview | null>(null);
  useEffect(() => { const id = location.pathname.split("/p/")[1]?.split(/[/?#]/)[0]; if (id && PREV.has(id)) setP(PREV.get(id)!); }, []);
  return (
    <div className="rn-wrap rn-notepage" aria-busy="true" aria-label="Abrindo nota">
      <article className="rn-note rn-preview">
        <header className="rn-note-head rn-note-top"><span className="rn-backbtn" /><span className="rn-author lg"><span className={"rn-av" + (p?.buyer ? " av-buyer" : "")}>{p?.ini || ""}</span><span><b>{p?.author || "\u00a0"}</b><small>{p?.line || "\u00a0"}</small></span></span></header>
        <div className="rn-note-media">
          {p?.src ? <div className="rn-slide">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p.src} alt="" /></div>
            : <div className="skel" style={{ aspectRatio: `${p?.ratio || .8}`, width: "100%" }} />}
        </div>
        <div className="rn-note-side"><div className="rn-note-body"><h1>{p?.title || <span className="skel" style={{ display: "block", height: 28, width: "70%" }} />}</h1>
          <span className="skel" style={{ display: "block", height: 14, width: "92%" }} /><span className="skel" style={{ display: "block", height: 14, width: "64%" }} /></div></div>
      </article>
    </div>
  );
}

/** Moldura do modal da nota: fundo escuro, fechar com X, Esc ou toque fora; trava a rolagem do feed. */
export function NoteModal({ children }: { children: ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    document.body.classList.add("locked", "ig-modal-open");
    const k = (e: KeyboardEvent) => e.key === "Escape" && router.back(); addEventListener("keydown", k);
    return () => { document.body.classList.remove("locked", "ig-modal-open"); removeEventListener("keydown", k); };
  }, [router]);
  return (
    <div className="ig-modal" role="dialog" aria-modal="true" aria-label="Nota" onClick={(e) => e.target === e.currentTarget && router.back()}>
      <button type="button" className="ig-modal-x" aria-label="Fechar" onClick={() => router.back()}><Icon n="x" /></button>
      <div className="ig-modal-box">{children}</div>
    </div>
  );
}

export function ModalBack() {
  const router = useRouter();
  return <button type="button" className="rn-backbtn" aria-label="Fechar" onClick={() => router.back()}><Icon n="left" /></button>;
}

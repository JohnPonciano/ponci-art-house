import "server-only";
import { createClient } from "@/lib/supabase/server";

import { type Topic, type Person, type PostMedia, type Comment, type Post } from "@/lib/community";
import { searchTerm, likeLiteral } from "@/lib/search";
export * from "@/lib/community";
const PERSON = "id,role,display_name,city,practice,member_code,show_name,handle,avatar_path";
export const SEL = `id,kind,topic,title,body,created_at,removed_at,removed_reason,author:profiles!posts_artist_id_fkey(${PERSON}),media:post_media(id,position,path,gen,w,h),work:works(id,slug,title,year,price,status,h,w,gen,image_path,img_w,img_h,medium,no,original_for_sale),likes:post_likes(count),comments:post_comments(count)`;
const one = (x: any) => (Array.isArray(x) ? x[0] : x);
const cnt = (x: any) => (Array.isArray(x) ? x[0]?.count ?? 0 : x?.count ?? 0);
export const norm = (p: any): Post => ({ ...p, author: one(p.author), work: one(p.work) || null, likes: cnt(p.likes), comments: cnt(p.comments),
  media: (p.media || []).slice().sort((a: PostMedia, b: PostMedia) => a.position - b.position) });
export const PAGE = 12;

export type FeedMode = "tudo" | "seguindo" | "salvos";
/** Feed cronológico (sem algoritmo), filtrável por espaço. */
export async function feed(meId: string, mode: FeedMode, topic?: Topic | null, before?: string, search?: string, size = PAGE) {
  const sb = await createClient();
  let q = sb.from("posts").select(SEL).is("removed_at", null).order("created_at", { ascending: false }).limit(size + 1);
  const term = likeLiteral(searchTerm(search));
  if (term) q = q.or(`title.ilike.%${term}%,body.ilike.%${term}%`);
  if (before) q = q.lt("created_at", before);
  if (topic) q = q.eq("topic", topic);
  if (mode === "seguindo") {
    const ids = (await sb.from("follows").select("artist_id").eq("member_id", meId)).data?.map((f: any) => f.artist_id) || [];
    q = q.in("artist_id", [...ids, meId]);
  }
  if (mode === "salvos") {
    const ids = (await sb.from("post_saves").select("post_id").eq("member_id", meId)).data?.map((s: any) => s.post_id) || [];
    if (!ids.length) return { posts: [] as Post[], more: false };
    q = q.in("id", ids);
  }
  const rows = (((await q).data as any[]) || []).map(norm);
  return { posts: rows.slice(0, size), more: rows.length > size };
}
/** Busca de pessoas: artistas e o perfil oficial pelo nome, @, técnica ou cidade.
    Colecionadores ficam de fora (aparecem por código e não são procurados pelo nome). */
export async function searchPeople(q: string, size = 12) {
  // "@ana_silva" procura "ana_silva" (o @ não faz parte do handle nem do nome)
  const raw = searchTerm(q).replace(/^@+/, ""); if (raw.length < 2) return [] as Person[];
  const term = likeLiteral(raw);
  const sb = await createClient();
  const { data } = await sb.from("profiles").select(PERSON).eq("role", "artist").eq("status", "active")
    .or(`display_name.ilike.%${term}%,handle.ilike.%${term}%,practice.ilike.%${term}%,city.ilike.%${term}%`)
    .order("display_name").limit(size);
  return ((data as any[]) || []) as Person[];
}
/** Artistas para seguir: ativos, que a pessoa ainda não segue; quem publicou há pouco vem primeiro. */
export async function suggestedArtists(meId: string, size = 8) {
  const sb = await createClient();
  const [{ data: arts }, follows, { data: recent }] = await Promise.all([
    sb.from("profiles").select(PERSON).eq("role", "artist").eq("status", "active").neq("member_code", "PONCI").neq("id", meId).limit(200),
    myFollows(meId),
    sb.from("posts").select("artist_id,created_at").is("removed_at", null).order("created_at", { ascending: false }).limit(200),
  ]);
  const last = new Map<string, number>(); ((recent as any[]) || []).forEach((r, i) => { if (!last.has(r.artist_id)) last.set(r.artist_id, i); });
  return (((arts as any[]) || []) as Person[]).filter((a) => !follows.has(a.id))
    .sort((a, b) => (last.get(a.id) ?? 1e9) - (last.get(b.id) ?? 1e9) || a.display_name.localeCompare(b.display_name, "pt-BR")).slice(0, size);
}

/** Perfil público na comunidade (por código de membro) com números que não expõem seguidores. */
export async function memberByCode(code: string) {
  const sb = await createClient();
  // código de membro tem prioridade; só depois o @ (um @ pode coincidir com o código de outra pessoa, ex.: "PONCI" e @ponci)
  const cols = "id,role,display_name,city,practice,bio,member_code,show_name,created_at,status,handle,avatar_path";
  const byCode = await sb.from("profiles").select(cols).eq("member_code", code.replace(/[^A-Za-z0-9-]/g, "").toUpperCase()).maybeSingle();
  const data = byCode.data || (await sb.from("profiles").select(cols).eq("handle", code.replace(/^@/, "").toLowerCase().replace(/[^a-z0-9._]/g, "")).maybeSingle()).data;
  if (!data) return null;
  const { data: ps } = await sb.from("posts").select("id,likes:post_likes(count)").eq("artist_id", data.id).is("removed_at", null);
  const likes = ((ps as any[]) || []).reduce((s, p) => s + cnt(p.likes), 0);
  return { ...(data as any), posts: (ps || []).length, likes } as Person & { bio: string; created_at: string; posts: number; likes: number; status: string };
}
export async function likedBy(meId: string, size = 40) {
  const sb = await createClient();
  const ids = (await sb.from("post_likes").select("post_id").eq("member_id", meId).order("created_at", { ascending: false }).limit(size)).data?.map((r: any) => r.post_id) || [];
  if (!ids.length) return [] as Post[];
  const { data } = await sb.from("posts").select(SEL).in("id", ids).is("removed_at", null);
  const by = new Map(((data as any[]) || []).map((p) => [p.id, norm(p)]));
  return ids.map((i) => by.get(i)).filter(Boolean) as Post[];
}
export async function postById(id: string) {
  const sb = await createClient();
  const { data } = await sb.from("posts").select(SEL).eq("id", id).maybeSingle();
  return data ? norm(data) : null;
}
export async function postsByAuthor(authorId: string, includeRemoved = false) {
  const sb = await createClient();
  let q = sb.from("posts").select(SEL).eq("artist_id", authorId).order("created_at", { ascending: false }).limit(60);
  if (!includeRemoved) q = q.is("removed_at", null);
  return (((await q).data as any[]) || []).map(norm);
}
export const postsByArtist = postsByAuthor;

/** Comentários de várias publicações de uma vez (para o feed) ou de uma (página da publicação). */
export async function commentsFor(postIds: string[]): Promise<Record<string, Comment[]>> {
  if (!postIds.length) return {};
  const sb = await createClient();
  const { data } = await sb.from("post_comments").select(`id,post_id,parent_id,body,created_at,removed_at,author:profiles!post_comments_author_id_fkey(${PERSON})`)
    .in("post_id", postIds).is("removed_at", null).order("created_at", { ascending: true }).limit(500);
  const out: Record<string, Comment[]> = {};
  for (const c of (data as any[]) || []) (out[c.post_id] ||= []).push({ ...c, author: one(c.author) });
  return out;
}
const ids = async (table: string, col: string, meCol: string, meId: string) => {
  const sb = await createClient();
  return new Set(((await sb.from(table).select(col).eq(meCol, meId)).data || []).map((r: any) => r[col]));
};
export const mySaves = (meId: string) => ids("post_saves", "post_id", "member_id", meId);
export const myLikes = (meId: string) => ids("post_likes", "post_id", "member_id", meId);
export const myFollows = (meId: string) => ids("follows", "artist_id", "member_id", meId);
export const myInterests = (meId: string) => ids("post_interests", "post_id", "buyer_id", meId);

export async function artistsDirectory() {
  const sb = await createClient();
  const { data } = await sb.from("profiles").select("id,display_name,city,practice,member_code").eq("role", "artist").eq("status", "active").order("display_name");
  return data || [];
}
export async function artistByCode(code: string) {
  const sb = await createClient();
  const { data } = await sb.from("profiles").select("id,display_name,city,practice,bio,member_code,role").eq("member_code", code).maybeSingle();
  return data && data.role === "artist" ? data : null;
}
/** Interesses recebidos pela artista (o colecionador aparece só pelo código e pela cidade). */
export async function interestsForArtist(artistId: string) {
  const sb = await createClient();
  const { data } = await sb.from("post_interests")
    .select("id,created_at,seen_at,post:posts!inner(id,body,kind,artist_id,work:works(slug,title)),buyer:profiles!post_interests_buyer_id_fkey(member_code,city)")
    .eq("post.artist_id", artistId).order("created_at", { ascending: false }).limit(50);
  return ((data as any[]) || []).map((i) => ({ ...i, post: one(i.post), buyer: one(i.buyer), work: one(one(i.post)?.work) }));
}
export async function diaryStats() {
  const sb = await createClient();
  const { data } = await sb.rpc("diary_stats");
  return (data as any) || { followers: 0, saves: 0, interests: 0, unseen: 0, posts: 0 };
}
export type Activity = { kind: "comment" | "reply" | "like"; created_at: string; post_id: string; body: string; fresh: boolean; role: string; member_code: string; city: string; name: string | null };
export async function activity(): Promise<{ unseen: number; items: Activity[] }> {
  const sb = await createClient();
  const { data } = await sb.rpc("community_activity");
  return (data as any) || { unseen: 0, items: [] };
}

/** Id do perfil oficial da PONCI (null se a migração ainda não rodou). */
export async function officialId(): Promise<string | null> {
  const sb = await createClient();
  const { data, error } = await sb.rpc("official_id");
  return error ? null : (data as string) || null;
}

/* ---------- Coleção ---------- */
export type CollectionItem = {
  order_id: string; work_id: string; title: string; year: number; medium: string; h: number; w: number; cat: string; gen: any;
  image_path: string | null; img_w: number | null; img_h: number | null; reproduction: boolean; note: string; acquired: string;
  artist_name: string; artist_code: string; artist_handle: string | null;
};
/** Obras que o membro escolheu mostrar (vazio se a migração ainda não rodou). */
export async function collectionOf(memberId: string): Promise<CollectionItem[]> {
  const sb = await createClient();
  const { data, error } = await sb.rpc("collection_of", { p_member: memberId });
  return error ? [] : ((data as any[]) || []);
}
/** Para o próprio colecionador: todas as obras recebidas, com a escolha de mostrar ou não. */
export async function myCollection(meId: string) {
  const sb = await createClient();
  const [{ data: os }, { data: ci }] = await Promise.all([
    sb.from("orders").select("id,stage,cancelled_at,delivered_at,work:works!inner(id,title,year,medium,h,w,cat,gen,image_path,img_w,img_h,reproduction,artist:profiles!works_artist_id_fkey(display_name,member_code))")
      .eq("buyer_id", meId).eq("stage", 3).order("delivered_at", { ascending: false }),
    sb.from("collection_items").select("order_id,visible,note").eq("buyer_id", meId),
  ]);
  const by = Object.fromEntries(((ci as any[]) || []).map((c) => [c.order_id, c]));
  const one = (x: any) => (Array.isArray(x) ? x[0] : x);
  return ((os as any[]) || []).filter((o) => !o.cancelled_at).map((o) => {
    const w = one(o.work); return { order_id: o.id as string, delivered_at: o.delivered_at as string | null, work: { ...w, artist: one(w.artist) }, visible: !!by[o.id]?.visible, note: (by[o.id]?.note as string) || "" };
  });
}

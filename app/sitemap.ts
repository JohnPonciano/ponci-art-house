import type { MetadataRoute } from "next";
import { ORIGIN, PUBLIC_PAGES } from "@/lib/ai";
import { publicWorksIndex } from "@/lib/data";

/* Sitemap: páginas públicas fixas + uma página por obra publicada (/obra/[slug]). */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const works = await publicWorksIndex();
  return [
    ...PUBLIC_PAGES.map((p) => ({ url: ORIGIN + p.path, changeFrequency: p.freq, priority: p.priority })),
    { url: `${ORIGIN}/llms.txt`, changeFrequency: "monthly" as const, priority: 0.5 },
    ...works.map((w) => ({ url: `${ORIGIN}/obra/${w.slug}`, lastModified: new Date(w.created_at), changeFrequency: "weekly" as const, priority: 0.8 })),
  ];
}

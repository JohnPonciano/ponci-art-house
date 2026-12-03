import Link from "next/link";
import { notFound } from "next/navigation";
import { curationDesk } from "@/lib/admin";
import { printCatalog } from "@/lib/prints";
import { PageHead } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { CurationDesk } from "@/components/curadoria/CurationDesk";

export const metadata = { title: "Mesa de curadoria" };

export default async function Mesa({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [d, cat] = await Promise.all([curationDesk(id), printCatalog()]);
  if (!d) notFound();
  return (
    <div className="wrap">
      <p style={{ margin: "16px 0 0" }}><Link className="linkbtn" href="/admin/curadoria"><Icon n="left" /> Voltar à fila</Link></p>
      <PageHead title={d.work.title} label="Mesa de curadoria" intro={`${(d.work as any).artist?.display_name || ""} · ${d.work.status === "review" ? "em curadoria" : "já decidida"}`} count={d.work.changes_requested_at ? "Aguardando ajustes" : "Em análise"} />
      <CurationDesk w={d.work as any} masterUrl={d.masterUrl} log={d.log} mine={d.mine} peers={d.peers} all={d.all}
        catalog={cat.rulesReady ? { products: cat.products, sizes: cat.sizes, avail: cat.avail } : null} />
      <div style={{ height: "clamp(72px,10vw,140px)" }} />
    </div>
  );
}

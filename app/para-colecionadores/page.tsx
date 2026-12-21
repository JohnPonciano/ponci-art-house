import type { Metadata } from "next";
import { PublicShell } from "@/components/Shells";
import { ForWho } from "@/components/ForWho";
import { getMe } from "@/lib/supabase/server";
import { currentCommissionPct } from "@/lib/data";
import { fmtPct } from "@/lib/format";
import { COLLECTOR_FAQ, ORIGIN } from "@/lib/ai";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Para colecionadores: compre arte original de artistas brasileiros",
  description: "Compre obras originais e prints direto de artistas brasileiros com curadoria, pagamento em custódia, contrato, entrega com rastreio e certificado de procedência. Entrar é gratuito.",
  alternates: { canonical: `${ORIGIN}/para-colecionadores` },
};

export default async function ParaColecionadores() {
  const [me, pct] = await Promise.all([getMe(), currentCommissionPct()]);
  return (
    <PublicShell me={me}>
      <ForWho role="buyer" title="Colecionadores" label="Compre arte na PONCI"
        intro={<>Obras que não estão em nenhuma outra vitrine, <em>direto de quem fez</em>, com documentação e pagamento protegido.</>}
        count={<>Entrada<br />gratuita</>}
        steps={[
          ["Peça acesso", "Conte quem você é. Depois da verificação, o acervo completo, os preços e a disponibilidade se abrem."],
          ["Escolha", "Original ou print em vários tamanhos. Guarde favoritas e siga artistas pelo diário de ateliê."],
          ["Pague em custódia", "Pix ou cartão. O valor só vai para a artista depois que a obra chega."],
          ["Receba com certificado", "Entrega com rastreio, 7 dias para arrependimento e certificado de procedência numerado."],
        ]}
        faq={COLLECTOR_FAQ(fmtPct(pct))}
        other={{ href: "/para-artistas", text: "É artista? Veja como vender na PONCI." }} />
    </PublicShell>
  );
}

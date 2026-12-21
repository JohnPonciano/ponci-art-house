import type { Metadata } from "next";
import { PublicShell } from "@/components/Shells";
import { ForWho } from "@/components/ForWho";
import { getMe } from "@/lib/supabase/server";
import { currentCommissionPct } from "@/lib/data";
import { fmtPct } from "@/lib/format";
import { ARTIST_FAQ, ORIGIN } from "@/lib/ai";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Para artistas: venda sua arte com curadoria",
  description: "Venda obras originais e prints para colecionadores verificados no Brasil. Sem mensalidade, preço definido por você, pagamento em custódia, contrato e certificado. Peça seu convite.",
  alternates: { canonical: `${ORIGIN}/para-artistas` },
};

export default async function ParaArtistas() {
  const [me, pct] = await Promise.all([getMe(), currentCommissionPct()]);
  const p = fmtPct(pct);
  return (
    <PublicShell me={me}>
      <ForWho role="artist" title="Artistas" label="Venda sua arte na PONCI"
        intro={<>Um lugar para vender obra original e print <em>sem disputar atenção com milhares de anúncios</em>. Você define o preço; a PONCI cuida do resto.</>}
        count={<>{p}%<br />só na venda</>}
        steps={[
          ["Peça o convite", "Envie um link do seu portfólio (Instagram, site ou pasta). A curadoria responde a cada pedido."],
          ["Cadastre as obras", "Foto, técnica, medidas e preço. A curadoria revisa antes de publicar para os colecionadores."],
          ["Libere os prints", "Se quiser, autorize reproduções em vários tamanhos: a gráfica imprime e entrega, e você ganha por cópia."],
          ["Receba com segurança", `O comprador paga em custódia. Entregue a obra e receba o valor menos ${p}% em até 7 dias.`],
        ]}
        faq={ARTIST_FAQ(p)}
        other={{ href: "/para-colecionadores", text: "Quer comprar arte? Veja a página para colecionadores." }} />
    </PublicShell>
  );
}

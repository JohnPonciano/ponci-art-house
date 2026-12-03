import type { ReactNode } from "react";
import { counts, salesAttention, printAttention } from "@/lib/admin";
import { CrmNav, type CrmGroup } from "./CrmNav";
import { TestSwitch } from "./TestSwitch";

/** Layout do CRM (painel admin): menu lateral fixo, barra de topo, área de trabalho. */
export async function CrmShell({ children, email, com }: { children: ReactNode; email: string; com: string }) {
  const [c, sales, prints] = await Promise.all([counts(), salesAttention(), printAttention()]);
  const groups: CrmGroup[] = [
    { label: "Operação", items: [
      { href: "/admin", label: "Caixa de entrada", icon: "inbox" },
      { href: "/admin/pagamentos", label: "Pagamentos", icon: "bag" },
      { href: "/admin/vendas", label: "Originais", icon: "image", badge: sales || undefined },
      { href: "/admin/pedidos-prints", label: "Prints e quadros", icon: "truck", badge: prints || undefined },
      { href: "/admin/solicitacoes", label: "Suporte e LGPD", icon: "chat", badge: c.sol || undefined },
    ] },
    { label: "Rede", items: [
      { href: "/admin/curadoria", label: "Curadoria", icon: "check", badge: c.review || undefined },
      { href: "/admin/pedidos", label: "Entradas", icon: "user", badge: c.reqs || undefined },
      { href: "/admin/membros", label: "Membros", icon: "users", badge: c.pend || undefined },
      { href: "/admin/convites", label: "Convites", icon: "share" },
      { href: "/admin/diario", label: "Moderação", icon: "shield" },
      { href: "/admin/instagram", label: "Instagram", icon: "grid" },
      { href: "/admin/shopee", label: "Shopee", icon: "bag" },
    ] },
    { label: "Configuração", items: [
      { href: "/admin/prints", label: "Catálogo de prints", icon: "list" },
      { href: "/admin/regras", label: "Regras comerciais", icon: "sliders" },
      { href: "/admin/documentos", label: "Documentos", icon: "book" },
      { href: "/admin/compliance", label: "Compliance", icon: "lock" },
      { href: "/admin/auditoria", label: "Auditoria", icon: "copy" },
      { href: "/seguranca", label: "Segurança", icon: "shield" },
      { href: "/admin/conta", label: "Senha", icon: "lock" },
    ] },
  ];
  return (
    <div className="crm">
      <a className="skip" href="#main">Pular para o conteúdo</a>
      <CrmNav groups={groups} email={email} com={com} />
      <div className="crm-body">
        <header className="crm-top">
          <span className="crm-top-l"><span className="crm-dot" aria-hidden="true" />CRM · PONCI</span>
          <span className="crm-top-r"><TestSwitch /><a className="crm-out" href="/colecionador">Ver o acervo</a><a className="crm-out" href={com}>Comunidade</a></span>
        </header>
        <main id="main" tabIndex={-1} className="crm-main">{children}</main>
      </div>
    </div>
  );
}

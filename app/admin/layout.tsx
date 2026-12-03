import { redirect } from "next/navigation";
import { getAdmin, adminByEmail, authLevel } from "@/lib/supabase/server";
import { headers } from "next/headers";
import { communityHome } from "@/lib/site";
import { CrmShell } from "@/components/CrmShell";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // painel exige sessão verificada com o segundo fator (aal2)
  if (!(await adminByEmail())) redirect("/entrar/admin");
  const lvl = await authLevel();
  if (lvl.current !== "aal2") redirect(lvl.needsCode ? "/entrar/verificacao?next=/admin" : "/seguranca");
  const admin = await getAdmin();
  if (!admin) redirect("/entrar/admin");
  return <CrmShell email={admin.email} com={communityHome((await headers()).get("host"))}>{children}</CrmShell>;
}

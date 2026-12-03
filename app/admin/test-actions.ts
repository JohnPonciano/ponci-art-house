"use server";
import { redirect } from "next/navigation";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/* Contas de teste do admin: um clique para entrar como artista ou colecionador de teste (@demo.ponci.art).
   A senha é aleatória e mora no cofre do banco; só o admin (com segundo fator) consegue pedir ao banco.
   Para voltar ao painel, entra de novo como admin (com o código). */
export async function adminSwitchTo(role: "artist" | "buyer") {
  const sb = await createClient();
  const { data: cr, error } = await sb.rpc("admin_test_credentials", { p_role: role });
  if (error || !cr) return { ok: false as const, error: error?.message || "Não deu para preparar a conta de teste." };
  const c = cr as { email: string; password: string; exists: boolean; invite?: string; cpf?: string; phone?: string; name?: string; docs?: string[] };
  if (!c.exists) {
    // cria a conta pelo cadastro normal (com convite de teste), sem mexer na sessão do admin
    const anon = createSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const r = await anon.auth.signUp({ email: c.email, password: c.password, options: { data: {
      invite_code: c.invite, full_name: c.name, display_name: c.name, cpf: c.cpf, phone: c.phone, city: "São Paulo/SP", practice: role === "artist" ? "Teste" : "",
      accepted_documents: c.docs || [], user_agent: "PONCI admin · conta de teste" } } });
    if (r.error && !/already/i.test(r.error.message)) return { ok: false as const, error: "Não deu para criar a conta de teste: " + r.error.message };
  }
  const f = await sb.rpc("admin_test_finalize", { p_role: role });
  if (f.error) return { ok: false as const, error: f.error.message };
  await sb.auth.signOut({ scope: "local" });
  const s = await sb.auth.signInWithPassword({ email: c.email, password: c.password });
  if (s.error) return { ok: false as const, error: "Não deu para entrar na conta de teste: " + s.error.message };
  redirect(role === "artist" ? "/artista/obras" : "/colecionador");
}

/** Sai da conta de teste e volta para o login do admin. */
export async function leaveTestAccount() {
  const sb = await createClient();
  await sb.auth.signOut({ scope: "local" });
  redirect("/entrar/admin");
}

"use client";
import { useTransition } from "react";
import { adminSwitchTo, leaveTestAccount } from "@/app/admin/test-actions";
import { useToast } from "./Toast";

/** No painel: entrar como artista ou colecionador de teste. */
export function TestSwitch() {
  const toast = useToast(); const [pending, start] = useTransition();
  const go = (role: "artist" | "buyer") => start(async () => { const r = await adminSwitchTo(role); if (r && !r.ok) toast(r.error); });
  return (
    <span className="sub-g"><span className="sub-l">Testar como</span>
      <button type="button" className="sub-btn" disabled={pending} onClick={() => go("artist")}>{pending ? "Entrando…" : "Artista (teste)"}</button>
      <button type="button" className="sub-btn" disabled={pending} onClick={() => go("buyer")}>{pending ? "Entrando…" : "Colecionador (teste)"}</button>
    </span>
  );
}

/** Na conta de teste: lembrete fixo e o caminho de volta ao painel. */
export function TestBanner() {
  const [pending, start] = useTransition();
  return (
    <div className="test-band" role="status"><span><b>Conta de teste</b> · só você e outras contas de teste veem o que é feito aqui. Quadros não vão para a gráfica.</span>
      <button type="button" disabled={pending} onClick={() => start(async () => { await leaveTestAccount(); })}>{pending ? "Saindo…" : "Voltar ao admin"}</button></div>
  );
}

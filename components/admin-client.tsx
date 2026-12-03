"use client";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "./Icon";
import { useToast } from "./Toast";
import { Field } from "./forms/Field";
import { createClient } from "@/lib/supabase/client";
import * as A from "@/app/admin/actions";

export function AdminButton({ action, args, ok, className = "btn sm", confirm, children, go }: {
  action: keyof typeof A; args: any[]; ok: string; className?: string; confirm?: ReactNode; children: ReactNode; go?: string;
}) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition(); const [ask, setAsk] = useState(false);
  const fire = () => start(async () => {
    const r = await (A[action] as any)(...args);
    const msg = !r.ok ? r.error : r.data && typeof r.data === "object" && "emailed" in r.data
      ? (r.data.emailed ? "Aprovado. Convite enviado por e-mail." : `Aprovado, mas o e-mail não saiu: ${r.data.emailError} Use “Copiar convite”.`) : ok;
    toast(msg); setAsk(false); if (r.ok && go) router.push(go); else router.refresh();
  });
  if (confirm && ask) return (<>
    <span className="hint">{confirm}</span>
    <button type="button" className="btn sm ocre" disabled={pending} onClick={fire}>{pending ? "Aguarde…" : <>Confirmar <Icon n="check" /></>}</button>
    <button type="button" className="linkbtn" onClick={() => setAsk(false)}>Cancelar</button></>);
  return <button type="button" className={className} disabled={pending} onClick={() => (confirm ? setAsk(true) : fire())}>{pending ? "Aguarde…" : children}</button>;
}

export function inviteMessage(name: string, code: string, role: string, origin = "https://ponci.art") {
  const perfil = role === "artist" ? "artista" : "colecionador";
  return `Olá, ${name.split(" ")[0]}.\n\nSeu acesso à PONCI, rede privada de arte, foi aprovado.\n\nCódigo de convite: ${code}\nCrie sua conta em: ${origin}/cadastro?perfil=${perfil}&codigo=${encodeURIComponent(code)}\n\nO código é pessoal e vale para um cadastro.\n\nPONCI`;
}

export function InviteShare({ name, email, code, role }: { name: string; email?: string; code: string; role: string }) {
  const toast = useToast();
  const [canShare, setCanShare] = useState(false);
  useEffect(() => { setCanShare(typeof navigator !== "undefined" && "share" in navigator); }, []);
  const msg = inviteMessage(name, code, role, typeof window !== "undefined" ? location.origin : "https://ponci.art");
  return (<>
    <code className="code-tag">{code}</code>
    {canShare
      ? <button type="button" className="btn sm" onClick={async () => { try { await navigator.share({ title: "Convite PONCI", text: msg }); } catch { /* cancelado */ } }}><Icon n="share" /> Compartilhar convite</button> : null}
    <button type="button" className="btn sm ghost" onClick={async () => { try { await navigator.clipboard.writeText(msg); toast("Mensagem de convite copiada."); } catch { toast("Não foi possível copiar."); } }}>Copiar convite</button>
    {email && <a className="linkbtn" href={`mailto:${email}?subject=${encodeURIComponent("Seu convite para a PONCI")}&body=${encodeURIComponent(msg)}`}>Abrir no meu e-mail</a>}
  </>);
}

export function NewInviteForm() {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [v, setV] = useState({ role: "artist", uses: "1", note: "", auto: true }); const [code, setCode] = useState<{ code: string; role: string; note: string } | null>(null);
  return (
    <>
      <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); const n = +v.uses; if (!(n >= 1 && n <= 500)) { toast("Usos entre 1 e 500."); return; }
        start(async () => { const r = await A.createInvite(v.role as any, n, v.note, v.auto); if (!r.ok) { toast(r.error!); return; } setCode({ code: r.data, role: v.role, note: v.note }); toast("Convite criado."); router.refresh(); }); }}>
        <div className="field"><span className="lab">Perfil</span><div className="seg" role="group" aria-label="Perfil">
          <button type="button" aria-pressed={v.role === "artist"} onClick={() => setV({ ...v, role: "artist" })}>Artista</button>
          <button type="button" aria-pressed={v.role === "buyer"} onClick={() => setV({ ...v, role: "buyer" })}>Colecionador</button></div></div>
        <div className="two">
          <Field name="uses" label="Usos" type="number" min={1} max={500} inputMode="numeric" value={v.uses} onChange={(e: any) => setV({ ...v, uses: e.target.value })} />
          <Field name="note" label="Para quem (nota interna)" placeholder="Ex.: Ana Lima, indicada por Helena" value={v.note} onChange={(e: any) => setV({ ...v, note: e.target.value })} />
        </div>
        <label className="notice" style={{ cursor: "pointer" }}><input type="checkbox" checked={v.auto} onChange={(e) => setV({ ...v, auto: e.target.checked })} style={{ marginTop: 3 }} />
          <span>Ativar a conta direto no cadastro. Desmarcado, o membro fica aguardando a sua aprovação.</span></label>
        <div className="form-actions"><button className="btn" type="submit" disabled={pending}>{pending ? "Gerando…" : <>Gerar código <Icon n="plus" /></>}</button></div>
      </form>
      {code && <div className="ok-box" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginTop: 16 }}>
        <span>Novo código:</span><InviteShare name={code.note || "membro"} code={code.code} role={code.role} /></div>}
    </>
  );
}

export function PasswordForm() {
  const toast = useToast(); const [pending, start] = useTransition(); const [p1, setP1] = useState(""); const [p2, setP2] = useState(""); const [err, setErr] = useState("");
  return (
    <form className="form" noValidate onSubmit={(e) => { e.preventDefault();
      if (p1.length < 10) return setErr("Use pelo menos 10 caracteres."); if (p1 !== p2) return setErr("As senhas não conferem."); setErr("");
      start(async () => { const { error } = await createClient().auth.updateUser({ password: p1 }); toast(error ? ((error as any).code === "same_password" ? "A nova senha precisa ser diferente da anterior." : error.message) : "Senha alterada."); if (!error) { setP1(""); setP2(""); } }); }}>
      <Field name="p1" label="Nova senha" type="password" autoComplete="new-password" value={p1} onChange={(e: any) => setP1(e.target.value)} aside="10+ caracteres" />
      <Field name="p2" label="Repita a nova senha" type="password" autoComplete="new-password" value={p2} onChange={(e: any) => setP2(e.target.value)} error={err} />
      <div className="form-actions"><button className="btn" type="submit" disabled={pending}>{pending ? "Salvando…" : <>Trocar senha <Icon n="check" /></>}</button></div>
    </form>
  );
}

export function AdminLoginForm() {
  const router = useRouter(); const [email, setEmail] = useState(""); const [pass, setPass] = useState(""); const [status, setStatus] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setStatus("");
      const sb = createClient();
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pass });
      if (error) { setBusy(false); setStatus(error.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : error.message); return; }
      const { data } = await sb.rpc("admin_email");
      if (data !== true) { await sb.auth.signOut(); setBusy(false); setStatus("Esta conta não tem acesso ao painel."); return; }
      const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      router.replace(aal?.nextLevel === "aal2" ? "/entrar/verificacao?next=/admin" : "/seguranca"); router.refresh();
    }}>
      <Field name="email" label="E-mail" type="email" autoComplete="email" value={email} onChange={(e: any) => setEmail(e.target.value)} />
      <Field name="password" label="Senha" type="password" autoComplete="current-password" value={pass} onChange={(e: any) => setPass(e.target.value)} />
      <p className="form-status" role="alert">{status}</p>
      <div className="form-actions"><button className="btn" type="submit" disabled={busy}>{busy ? "Entrando…" : <>Entrar no painel <Icon n="right" /></>}</button><a className="linkbtn" href="/senha">Esqueci a senha</a></div>
    </form>
  );
}

export function RequestReply({ id, status, response }: { id: string; status: string; response: string }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [s, setS] = useState(status); const [r, setR] = useState(response);
  return (
    <form className="inline-form" onSubmit={(e) => { e.preventDefault(); start(async () => { const x = await A.updateRequest(id, s, r); toast(x.ok ? "Solicitação atualizada." : x.error!); router.refresh(); }); }}>
      <select value={s} onChange={(e) => setS(e.target.value)} aria-label="Situação" style={{ border: "var(--b)", padding: "8px", font: "500 13px var(--mono)", background: "var(--paper)" }}>
        <option value="aberta">Aberta</option><option value="em_andamento">Em andamento</option><option value="concluida">Concluída</option><option value="negada">Negada</option></select>
      <textarea value={r} onChange={(e) => setR(e.target.value)} rows={3} placeholder="Resposta ao membro" aria-label="Resposta" style={{ border: "var(--b)", padding: 8, font: "400 14px var(--grot)", background: "var(--paper)" }} />
      <button className="btn sm" type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar"}</button>
    </form>
  );
}

export function PublishDocForm({ slug, title, summary, body }: { slug: string; title: string; summary: string; body: string }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [v, setV] = useState({ title, summary, body }); const [ask, setAsk] = useState(false);
  const changed = v.body !== body || v.title !== title;
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); if (!ask) { setAsk(true); return; }
      start(async () => { const r = await A.publishDocument(slug, v.title, v.summary, v.body); toast(r.ok ? `Versão ${r.data} publicada. Os membros vão precisar aceitar de novo.` : r.error!); setAsk(false); router.refresh(); }); }}>
      <Field name={`t-${slug}`} label="Título" value={v.title} onChange={(e: any) => setV({ ...v, title: e.target.value })} />
      <Field name={`s-${slug}`} label="Resumo" value={v.summary} onChange={(e: any) => setV({ ...v, summary: e.target.value })} />
      <Field as="textarea" name={`b-${slug}`} rows={18} label="Texto (Markdown: ## título, - lista, **negrito**, > nota)" value={v.body} onChange={(e: any) => setV({ ...v, body: e.target.value })}
        style={{ fontFamily: "var(--mono)", fontSize: 13, lineHeight: 1.55 }} />
      {ask && <p className="err-box">Publicar como nova versão? Todos os membros afetados vão precisar aceitar de novo antes de continuar usando a rede.</p>}
      <div className="form-actions"><button className={"btn" + (ask ? " ocre" : "")} type="submit" disabled={pending || !changed}>{pending ? "Publicando…" : ask ? "Confirmar publicação" : "Publicar nova versão"}</button>
        {ask && <button type="button" className="linkbtn" onClick={() => setAsk(false)}>Cancelar</button>}{!changed && <p>Altere o texto para publicar uma nova versão.</p>}</div>
    </form>
  );
}

/** Curadoria: aprovar, pedir ajustes (com recado) ou recusar (com motivo). */
export function CurateActions({ id, title, preset = "", after }: { id: string; title: string; preset?: string; after?: string }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [mode, setModeRaw] = useState<"" | "ajustes" | "recusada">(""); const [note, setNote] = useState("");
  const setMode = (m: "" | "ajustes" | "recusada") => { setModeRaw(m); if (m === "ajustes" && preset && !note) setNote(preset); };
  const go = (d: "aprovada" | "ajustes" | "recusada") => start(async () => {
    const r = await A.curateWork(id, d, note);
    toast(r.ok ? (d === "aprovada" ? "Obra aprovada e publicada." : d === "ajustes" ? "Pedido de ajustes enviado à artista." : "Obra recusada. A artista vê o motivo.") : r.error);
    if (r.ok) { setMode(""); setNote(""); if (after) router.push(after); else router.refresh(); }
  });
  if (mode) return (
    <div className="curate-box">
      <label className="lab" htmlFor={"cn-" + id}>{mode === "ajustes" ? "O que a artista precisa ajustar?" : "Motivo da recusa (a artista vai ler)"}</label>
      <textarea id={"cn-" + id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} autoFocus
        placeholder={mode === "ajustes" ? "Ex.: a foto está com reflexo; envie uma com luz natural e informe a técnica completa." : "Ex.: a obra não segue a linha da curadoria deste ciclo."} />
      <span style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className={"btn sm" + (mode === "recusada" ? " ocre" : "")} disabled={pending || note.trim().length < 10} onClick={() => go(mode)}>
          {pending ? "Enviando…" : mode === "ajustes" ? "Enviar pedido de ajustes" : `Recusar “${title}”`}</button>
        <button type="button" className="linkbtn" onClick={() => { setMode(""); setNote(""); }}>Cancelar</button>
      </span>
    </div>);
  return (<>
    <button type="button" className="btn sm" disabled={pending} onClick={() => go("aprovada")}>{pending ? "Aguarde…" : <>Aprovar e publicar <Icon n="check" /></>}</button>
    <button type="button" className="btn sm ghost" disabled={pending} onClick={() => setMode("ajustes")}>Pedir ajustes <Icon n="edit" /></button>
    <button type="button" className="linkbtn" disabled={pending} onClick={() => setMode("recusada")}>Recusar</button></>);
}

/** Vendas: cancelar (antes do envio, com motivo) e registrar repasse à artista. */
export function SaleActions({ id, code, canCancel, canPayout, net }: { id: string; code: string; canCancel: boolean; canPayout: boolean; net: string }) {
  const toast = useToast(); const router = useRouter(); const [pending, start] = useTransition();
  const [mode, setMode] = useState<"" | "cancel" | "payout">(""); const [txt, setTxt] = useState("");
  const run = (fn: () => Promise<any>, ok: string) => start(async () => { const r = await fn(); toast(r.ok ? ok : r.error); if (r.ok) { setMode(""); setTxt(""); router.refresh(); } });
  if (mode === "cancel") return (
    <div className="curate-box">
      <label className="lab" htmlFor={"cx-" + id}>Motivo do cancelamento de {code}</label>
      <textarea id={"cx-" + id} rows={2} value={txt} onChange={(e) => setTxt(e.target.value)} autoFocus placeholder="Ex.: pagamento não feito em 48 h. Se já foi pago, anote aqui o estorno." />
      <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btn sm ocre" disabled={pending || txt.trim().length < 10} onClick={() => run(() => A.cancelOrder(id, txt), "Venda cancelada. A obra voltou para a vitrine.")}>{pending ? "Cancelando…" : "Cancelar venda"}</button>
        <button type="button" className="linkbtn" onClick={() => setMode("")}>Voltar</button></span>
    </div>);
  if (mode === "payout") return (
    <div className="curate-box">
      <label className="lab" htmlFor={"px-" + id}>Repasse de {net} à artista (opcional: como foi pago)</label>
      <input id={"px-" + id} value={txt} onChange={(e) => setTxt(e.target.value)} autoFocus placeholder="Ex.: PIX em 22/11, comprovante 123" maxLength={200} />
      <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => A.markPayout(id, txt), "Repasse registrado.")}>{pending ? "Registrando…" : <>Registrar repasse <Icon n="check" /></>}</button>
        <button type="button" className="linkbtn" onClick={() => setMode("")}>Voltar</button></span>
    </div>);
  return (<>
    {canPayout && <button type="button" className="btn sm" onClick={() => setMode("payout")}>Registrar repasse <Icon n="check" /></button>}
    {canCancel && <button type="button" className="linkbtn" onClick={() => setMode("cancel")}>Cancelar venda</button>}</>);
}

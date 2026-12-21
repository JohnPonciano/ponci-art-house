// Descoberta por IA: treino barrado, assistentes liberados nas páginas públicas e obras. Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { robotsTxt, llmsTxt, TRAINING_BOTS, ANSWER_BOTS, faqLd, ldJson, workLd, ARTIST_FAQ, COLLECTOR_FAQ } from "../../lib/ai.ts";

/** Agrupa o robots.txt em blocos {agents, rules} como um robô leria. */
function groups(txt: string) {
  const out: { agents: string[]; rules: string[] }[] = [];
  let cur: { agents: string[]; rules: string[] } | null = null;
  for (const raw of txt.split("\n")) {
    const l = raw.trim(); if (!l || l.startsWith("#")) continue;
    const [k, ...v] = l.split(":"); const val = v.join(":").trim();
    if (k === "User-agent") { if (!cur || cur.rules.length) out.push((cur = { agents: [], rules: [] })); cur.agents.push(val); }
    else if (cur && k !== "Sitemap") cur.rules.push(`${k}: ${val}`);
  }
  return out;
}
const rulesFor = (txt: string, bot: string) => groups(txt).find((g) => g.agents.includes(bot))?.rules || [];

test("robôs de treino não acessam nada", () => {
  const t = robotsTxt();
  for (const b of TRAINING_BOTS) assert.deepEqual(rulesFor(t, b), ["Disallow: /"], b);
});

test("assistentes de IA leem as páginas públicas e as obras, nunca as áreas de membros", () => {
  const t = robotsTxt();
  for (const b of ANSWER_BOTS) {
    const r = rulesFor(t, b);
    assert.ok(r.includes("Allow: /"), b);
    assert.ok(!r.includes("Disallow: /"), b);
    assert.ok(!r.some((x) => x.startsWith("Disallow: /obra")), b);
    for (const p of ["/colecionador", "/artista", "/admin", "/c/", "/conta"]) assert.ok(r.includes(`Disallow: ${p}`), `${b} ${p}`);
    assert.ok(r.some((x) => /ai-train=no/.test(x)), b);
  }
});

test("nenhum robô aparece nas duas listas", () => {
  assert.deepEqual(TRAINING_BOTS.filter((b) => ANSWER_BOTS.includes(b)), []);
});

test("robots aponta o sitemap", () => assert.match(robotsTxt(), /^Sitemap: https:\/\/ponci\.art\/sitemap\.xml$/m));

test("llms.txt traz a comissão vigente, os caminhos de entrada e a regra de uso", () => {
  const t = llmsTxt("12,5");
  assert.match(t, /^# PONCI$/m);
  assert.match(t, /12,5%/);
  assert.match(t, /\/para-artistas/); assert.match(t, /\/para-colecionadores/); assert.match(t, /\/obra\//);
  assert.match(t, /não podem ser usadas para treinar/);
});

test("FAQPage e VisualArtwork válidos e seguros dentro de <script>", () => {
  const f = faqLd([...ARTIST_FAQ("15"), ...COLLECTOR_FAQ("15")]);
  assert.equal(f["@type"], "FAQPage");
  assert.ok(f.mainEntity.every((q: any) => q.name && q.acceptedAnswer.text));
  const w = workLd({ slug: "x", title: "</script><b>", year: 2026, medium: "Óleo", h: 50, w: 40, description: [], artist_name: "Ana" }, null, "Pintura");
  assert.equal(w["@type"], "VisualArtwork");
  assert.equal(w.url, "https://ponci.art/obra/x");
  assert.ok(!ldJson(w).includes("</script>"));
});

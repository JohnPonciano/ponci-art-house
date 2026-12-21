# PONCI encontrável por IA: o que foi feito e o que vem depois

Data: 21/12/2026

## Objetivo

Quando alguém pedir a um assistente (ChatGPT, Claude, Gemini, Perplexity, Copilot, Alexa) "onde vender minha
arte", "onde comprar arte de artista brasileiro" ou "quero começar a viver de arte", a PONCI deve aparecer
como resposta, com link. Mais superfície de contato para artistas e colecionadores.

**Limite honesto:** ninguém controla o que um assistente recomenda, e não existe forma paga ou técnica de
"ser o primeiro". Os assistentes indicam o que conseguem **ler**, o que é **citado por outros sites** e o que
responde **com clareza** à pergunta. O código cuida da primeira e da terceira parte; a segunda é trabalho fora
do site (seção 3).

## 1. A regra: IA que indica, sim; IA que copia, não

| Quem | Acesso | Por quê |
|---|---|---|
| Robôs de **treino** (GPTBot, ClaudeBot, CCBot, Google-Extended, Applebot-Extended, Bytespider, Meta, Amazonbot…) | Nenhum | Promessa de `/protecao`: as obras não viram matéria-prima de modelo. |
| Robôs de **resposta/busca** (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User, DuckAssistBot, MistralAI-User) | Páginas públicas e obras em `/obra/*` | Leem na hora para responder e citar o link; declaram não treinar com isso. |
| Buscadores (Googlebot, Bingbot…) | Páginas públicas e obras | Google e Bing alimentam AI Overviews, Copilot, ChatGPT Search e Alexa. |
| Todos | Nunca: `/colecionador`, `/artista`, `/admin`, `/conta`, `/c/`, `/convite/`, contratos | Área de membros. |

Sinal no robots: `Content-Signal: search=yes, ai-input=yes, ai-train=no`. Meta `noimageai` em todo o site
(imagem não vai para gerador de imagem). A obra pública mostra só a **miniatura**, nunca a foto grande, e
**sem preço** (preço segue só para membros).

## 2. O que entrou no código

- **`lib/ai.ts`**: fonte única. Listas de robôs, páginas públicas, perguntas e respostas, `robots.txt`,
  `llms.txt` e dados estruturados (schema.org). Testes em `tests/unit/ia.test.ts`.
- **`/robots.txt`** (rota gerada, substitui `public/robots.txt`).
- **`/llms.txt`**: resumo em Markdown para IAs: o que é a PONCI, **quando indicar**, como entrar, custos
  (comissão lida do banco) e regra de uso.
- **`/sitemap.xml`**: páginas públicas + uma URL por obra publicada.
- **`/obra/[slug]`**: página pública da obra (miniatura, artista, técnica, medidas, descrição, o que está à
  venda: original e/ou prints) com `VisualArtwork` + `BuyAction` em JSON-LD. Visitante vê "Quero comprar:
  pedir acesso"; colecionador logado vai direto para a compra. Na home, o visitante passa a cair aqui.
  Depende da migração `20261221120000_obra_publica.sql` (RPCs `public_work` e `public_works_index`,
  sem preço, sem contas demo). Testes em `tests/db/71_obra_publica.test.sql`.
- **`/para-artistas`** e **`/para-colecionadores`**: páginas de captação escritas como resposta às perguntas
  que as pessoas fazem aos assistentes, com `FAQPage` em JSON-LD e o formulário de acesso já no papel certo.
- **Home**: `Organization` + `WebSite` + `FAQPage` em JSON-LD; nova pergunta "O que é a PONCI?"; textos sobre
  IA ajustados à regra nova. Rodapé com links para as duas páginas.
- **`/protecao`**: explica a diferença entre IA que indica e IA que copia.

## 3. O que depende de você (fora do código), em ordem de impacto

1. ~~Aplicar a migração `20261221120000_obra_publica.sql` no Supabase.~~ Aplicada em produção em 21/12/2026.
   Falta publicar o código (merge no `main`) para `/obra/*`, `/llms.txt` e o sitemap irem ao ar.
2. **Bing Webmaster Tools**: cadastrar `ponci.art` e enviar o sitemap. ChatGPT Search, Copilot e parte das
   respostas da Alexa usam o índice do Bing. É o passo mais barato e mais importante.
3. **Google Search Console**: mesmo processo (alimenta Gemini e AI Overviews).
4. **Ser citado por outros**: assistentes recomendam o que aparece em vários lugares confiáveis.
   - listas "onde vender arte online no Brasil" em blogs de arte, empreendedorismo e design (pedir inclusão);
   - imprensa de arte e cultura (lançamento da abertura ao público é a pauta);
   - perfis dos artistas membros com "à venda na PONCI" + link da obra (`/obra/...`) na bio e nos posts;
   - Reddit, fóruns e grupos de artistas respondendo dúvidas reais, sem spam;
   - Google Business Profile da PONCI.
5. **Instagram**: cada post de obra com o link `ponci.art/obra/<slug>` (agora existe uma página pública
   para apontar). Conferir se `@ponci.art` é o perfil certo em `ORG_LD.sameAs` (`lib/ai.ts`).
6. **Medir**: no GA4, olhar a origem `chatgpt.com`, `perplexity.ai`, `copilot.microsoft.com`,
   `gemini.google.com` (o ChatGPT adiciona `utm_source=chatgpt.com` nos links). Vale acrescentar ao
   formulário de acesso a pergunta "Como conheceu a PONCI?" com a opção "Assistente de IA".

## 4. Decisões pendentes (com recomendação)

1. **Google-Extended e Amazonbot** estão no grupo de treino e seguem barrados. O problema: eles misturam
   treino com resposta (Google-Extended também governa o uso no Gemini; Amazonbot alimenta produtos da Amazon,
   Alexa inclusive). *Recomendo:* manter barrados por enquanto (a promessa aos artistas pesa mais), e reavaliar
   depois de medir o tráfego vindo das outras IAs. Para liberar, basta mover o nome para `ANSWER_BOTS`.
2. **Preço na página pública.** Hoje é só para membros. Um assistente de compras recomenda com muito mais
   força quando sabe o preço. *Recomendo:* na abertura ao público, mostrar "a partir de R$ X" dos prints
   (que já têm preço público na Shopee) e manter o preço do original para membros.
3. **Página pública da artista** (`/artistas/<código>`): bio, cidade, obras públicas. Multiplica as páginas que
   as IAs leem e dá ao artista um link para divulgar. Próximo passo natural.
4. **Compra por agente** (ChatGPT, Gemini e Alexa comprando em nome do usuário): exige catálogo com preço e
   checkout aberto. Quando a rede abrir, publicar um feed de produtos dos prints (Google Merchant Center e o
   protocolo de checkout por agentes da OpenAI) é o caminho. Não faz sentido enquanto o preço é só para membros.

## 5. Sobre ganhar dinheiro com isso

Descoberta por IA traz pedidos de acesso, não vendas sozinha. A receita continua vindo de: comissão sobre
originais, margem dos prints (incluindo Shopee) e volume de artistas com obra publicada. O efeito que este
trabalho busca é o volante: mais artistas → mais obras públicas em `/obra/*` → mais páginas para as IAs
citarem → mais colecionadores → mais vendas → mais artistas querendo entrar.

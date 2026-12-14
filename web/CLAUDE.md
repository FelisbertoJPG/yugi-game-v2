# CLAUDE.md — `web/` (o front)

O detalhe do front (o catálogo dos testes em Node, a arquitetura de cada tela,
as armadilhas de CSS/DOM, as bancadas) mora na **base de conhecimento**
`memory_claude/frontend.md`. **Não a leia inteira**: Grep pelos termos do pedido
e leia só os parágrafos que a tarefa toca. Ela saiu daqui em 14/12/2026 porque
este arquivo é carregado INTEIRO a cada arquivo mexido em `web/`, e eram 300 KB.

O que não se negocia no front, em uma linha cada:
- HTML/CSS/JS puro, ESM, **zero dependências**; biblioteca é vendorizada em `web/vendor/`.
- Todo caminho é **relativo** (o Pages serve debaixo de `/yugi-game-v2/`); `caminhos.test.mjs` cobra.
- As regras do Yu-Gi-Oh! são do `ocgcore`: desenhe o que ele ofereceu.
- Toda página chama `manterVivo()`; texto de outra pessoa entra por `textContent`.
- Mudança visual se prova em bancada (`tools/bancada-*.mjs`), lógica em `node web/js/<assunto>.test.mjs`.

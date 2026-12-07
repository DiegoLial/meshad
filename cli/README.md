# @meshad/cli

O client do MeshAd: detecta a espera do agente de IA (silêncio de saída do comando), mostra ads no rodapé do terminal (linha única, bloco ou painel com borda — cores e emoji configuráveis) e os remove quando a atividade volta. Não há SLA numérico de latência para a remoção.

Zero dependências externas — o contrato de telemetria (`packages/schema`) é vendorizado em `src/schema/` para que este pacote seja instalável fora do monorepo (`npm install -g`). Mantenha os dois em sync — `test/schema-sync.test.js` garante isso. Este diretório é o espelho público do CLI do core privado (`apps/cli`, commit `fee7ccf`): espelha o código executável (`src/`, `bin/`, pacote e README) e os testes. `packages/schema`, `packages/creative` e `apps/api` não existem aqui, então os testes de sync com o monorepo (`schema-sync`, `creative-sync` e trechos de `news-color` e `play-arcade`) são pulados fora do core, com skip explícito.

## Comandos

`meshad <comando> [opções]`; todos aceitam `--help`. Códigos de saída: 0 ok · 1 erro de execução · 2 uso incorreto.

| Comando | O que faz |
|---|---|
| `init` | Opt-in explícito, registro na rede e criação do dispositivo |
| `status [--explain]` | Config, dispositivo, pacote em cache e ganhos; `--explain` mostra o último batch de telemetria, byte a byte |
| `earnings` | Ganhos: total, pendente, disponível, por dia |
| `balance` | Resumo de saldo (total / pendente / disponível) |
| `stats` | Impressões, cliques, CTR e ganhos |
| `payout <método> <usd>` | Pede um saque (`stripe`, `paypal`, `usdc`, `cloud_credits`). A API decide a disponibilidade; o fluxo exige aprovação administrativa e, no Stripe, KYC verificado. Mínimos: Stripe US$ 10, USDC US$ 50 |
| `verify` | Auditoria **da instalação**: o schema local rejeita eventos fora do contrato, permissões do diretório de config, destinos de rede conhecidos e assinaturas do pacote em cache. Não confundir com `verifyAd` do SDK, que verifica a assinatura de um criativo |
| `pause [1h\|1d\|forever]` · `resume` | Pausa e retoma os anúncios |
| `config [chave] [valor]` | Lê/escreve a configuração |
| `rotate-id` | Gera um novo `anon_id` e registra o dispositivo de novo |
| `report <ad_id>` | Denuncia um anúncio |
| `demo` | Simula um agente pensando e exercita o fluxo completo (anúncios fictícios) |
| `run [--play] [--news] -- <cmd>` | Envolve um comando; espera = silêncio de saída por mais de 1,5 s |
| `menu` | Menu interativo (também: `meshad` sem argumentos num terminal) |
| `play [jogo]` | Mini-jogos (veja abaixo) |
| `interests [list\|add\|set\|remove\|clear\|enable\|disable\|topics\|--ads on\|off]` | Tópicos locais, opt-in: manchetes opcionais e, separadamente, tópicos de anúncios (veja "Interesses de anúncios experimentais") |
| `uninstall` | Remove todos os dados locais do MeshAd |
| `update` | Atualiza o CLI para a última versão publicada |

## Instalar e usar (a partir deste diretório)

```bash
npm install
node bin/meshad.js init          # opt-in explícito + registro
node bin/meshad.js demo          # agente simulado, fluxo real de anúncio
node bin/meshad.js run -- aider  # wrapper para qualquer CLI
node bin/meshad.js earnings      # seus ganhos, direto do ledger
npm test                           # testes (FSM, telemetria, cache, render, schema-sync, e2e)
```

## Jogar enquanto o agente pensa (`meshad play`)

```bash
meshad play runner     # Wait Runner: 1 tecla (Espaço) pula, sessões curtas, P pausa
meshad play termo      # Termo Dev: a palavra dev do dia (5 letras, 6 tentativas)
meshad play snake      # Snake: setas / WASD / hjkl
meshad play flappy     # Flappy Term: Espaço ou ↑ bate asas
meshad play blocks     # Meshad Blocks: ←→ move, ↑/X gira, Z gira ao contrário, ↓ desce, Espaço solta
meshad play slide      # Slide 2048: setas / WASD / hjkl (Esc guarda os pontos)
meshad play chess      # Mate do Dia: digite o lance (e2e4, Nf3) + Enter
meshad play farois     # Faróis: um farol por linha, coluna e região de cor, sem se tocarem (diário)
meshad play equilibrio # Equilíbrio: grade 6x6 de ● ○ com pistas = e × (diário)
meshad play trilha     # Trilha: um caminho por 1..k em ordem, cobrindo todas as células (diário)
meshad play            # menu com todos os jogos, placar e manchetes
meshad run --play -- claude   # dentro do tmux: abre o jogo num split quando a espera passa do min_wait
```

> **Jogos v2:** Faróis, Equilíbrio e Trilha estão disponíveis no CLI em produção (instalado por `curl -fsSL https://meshad.io/install | sh`), com um card patrocinado abaixo do jogo nas superfícies fora do terminal (documentado no core).

`play` é um processo separado, com TTY próprio (tela alternativa): ele nunca lê nem repassa o stdin do agente. A única ponte com `meshad run --play` é o arquivo `play-state.json` no diretório de config (`{"state":"waiting"|"idle","ts":…}`, escrita atômica) — o jogo congela quando o agente está respondendo e retoma quando volta a pensar; Espaço continua jogando (free-play). Sem `run --play` e sem ter entrado no placar, `meshad play` é free-play local: nenhuma telemetria, nenhuma impressão, nenhuma rede. Mesma data UTC + mesmo jogo = mesma semente (mesma palavra, mesmos obstáculos); ao fim sai uma string para copiar, sem link.

Visual: cores em truecolor / 256 / 16 conforme `COLORTERM` e `TERM`; `NO_COLOR` (qualquer valor) ou saída sem TTY = texto simples, ainda jogável. O céu do jogo esquenta conforme o agente demora (só cosmético — não altera o motor nem o replay). Quando a resposta chega, aparece um cartão "SUA RESPOSTA ESTÁ PRONTA" (Espaço continua, Esc volta ao agente). Streaks e recordes ficam em `play-streaks.json` (0600, local) e esse arquivo não é enviado. Manchetes: `meshad` → Manchetes (filtro local pelos seus tópicos; `MESHAD_NEWS_FIXTURE=<arquivo.json>` troca a fonte por um arquivo, só para demos). Notícias são uma função opcional de conveniência, **não um formato publicitário pago**; qualquer fonte de exemplo (como o fixture com Metrópoles) é *demo — sem parceria*.

**Placar público (opcional, desligado por padrão).** Só depois de `meshad play --join-leaderboard <apelido>` (3–16 caracteres: letras, dígitos, `_`, `-`) o CLI passa a enviar placares de partidas concluídas, e `--leave-leaderboard` apaga o apelido e todos os seus placares no servidor (`--no-submit` desliga o envio numa execução). O apelido é público e não se liga a conta, `anon_id`, dispositivo, e-mail ou IP. Cada envio leva a data da semente (UTC), o log de entradas e a pontuação declarada; o servidor **reexecuta** a partida e só aceita se o resultado bater (`POST /v1/games/handles`, `POST /v1/games/scores`, `GET /v1/games/leaderboard`, `DELETE /v1/games/handles/me`). O servidor reexecuta os sete jogos `runner`, `termo`, `snake`, `flappy`, `blocks`, `slide` e `chess`; Faróis, Equilíbrio e Trilha não têm placar. É um placar casual, sem prêmio. **Pontos de jogo nunca viram dinheiro nem entram no ledger.** O jogo de blocos é o **Meshad Blocks**.

Patrocínio: um anúncio `ascii_panel` pode trazer `render.game` (um dos ids de `GAME_IDS` em `packages/creative`: `runner`, `termo`, `snake`, `flappy`, `blocks`, `slide`, `chess`) dentro da assinatura Ed25519. O `play` reverifica a assinatura com a chave pública local antes de desenhar a skin; se falhar, joga sem skin. Fora do tmux, `run --play` só escreve o estado e avisa para abrir `meshad play` em outro painel (nenhuma impressão é contada).

## Instalar como usuário final (fora do monorepo)

O CLI está disponível no [npm](https://www.npmjs.com/package/@meshad/cli) na versão **0.5.0**:

```bash
npm install -g @meshad/cli
meshad --version
meshad demo   # anúncios fictícios, offline, sem conta
meshad init   # opt-in explícito + registro
```

Se preferir, use o instalador do site:

```bash
curl -fsSL https://meshad.io/install | sh   # caminho principal: instala o tarball 0.5.0, checa Node/npm e já roda `meshad init`
meshad demo                                  # anúncios fictícios, offline, sem conta
meshad init
# a partir do repositório (este diretório): npm install -g .
```

Para conferir a versão publicada sem instalar globalmente: `npx @meshad/cli --version`.

## Privacidade em 10 linhas

1. O MeshAd **nunca lê prompt, código ou resposta**. A telemetria é uma allowlist fechada: evento (início/fim de espera, impressão, clique), horário, um UUID anônimo rotacionável, tipo do terminal, versão do SDK e, conforme o evento, duração, `ad_id` e superfície. Isso vale para `POST /v1/telemetry/events`; o CLI também faz outras requisições, sem conteúdo seu: registro/vínculo do dispositivo (`anon_id`, plataforma, versão), busca do pacote de anúncios assinados, ganhos/saque (com sua API key), feed público de notícias (`GET /v1/news/feed`, anônimo: não envia seus tópicos, o filtro é local) e, só se você entrar no placar, apelido + log + pontuação. `meshad verify` confere os destinos conhecidos.
2. Todo evento é validado contra o schema público (`packages/schema`) **antes** de entrar na fila — um evento fora do contrato lança exceção (bug, não condição).
3. `meshad status --explain` mostra o último batch enviado, byte a byte, e o destino.
4. O wrapper `run` observa apenas o *timing* dos bytes do seu comando — os chunks passam intactos, o detector vê só timestamps.
5. Anúncio só renderiza com assinatura Ed25519 válida da rede; payload adulterado é descartado silenciosamente.
6. Sem TTY → nenhum render. Sem rede → nenhum anúncio, nenhum erro. Fail-closed sempre.
7. `meshad pause forever` e `meshad uninstall` fazem exatamente o que dizem, sem dark patterns.
8. Frequency cap local (default 6/h) aplicado antes de exibir; a pré-busca não é uma impressão.
9. Impressão só conta com ≥2s de exibição durante espera real.
10. Config legível em `~/.config/meshad/config.json` (0600), nunca ofuscada.

## Idiomas

O CLI fala inglês e português (pt-BR). Resolução: `MESHAD_LANG` → `meshad config lang pt-BR` → `LANG` do sistema → inglês. Fluxos traduzidos: consentimento do `init`, `demo`, `earnings`, `status` (incl. `--explain`), `pause`/`resume`, `uninstall`. As telas de `--help` permanecem em inglês (convenção de ferramentas dev). Catálogos em `src/i18n.js` — chave ausente cai para o inglês, nunca quebra.

## Interesses de anúncios experimentais

> **Protótipo, desligado por padrão.** Exige consentimento explícito no CLI **e** `targeting_enabled` ligado no servidor. O perfil fica no dispositivo; o servidor entrega o mesmo lote de candidatos assinados a todos. Todos os candidatos são não faturáveis: este fluxo não gera ganho nem cobrança. Detalhes e limites estão na documentação de segmentação privacy-first do core. O seletor do CLI não oferece tópicos sensíveis (apostas, política, adulto, álcool, saúde).

```bash
meshad interests list                    # taxonomia e seleção local
meshad interests set iab1_auto iab1_tech # substitui tópicos de anúncios
meshad interests --ads on                # consentimento separado das notícias
meshad interests --ads off               # revoga o consentimento de anúncios
meshad interests clear                   # apaga anúncios, sem tocar nas notícias
```

Os tópicos e o consentimento de anúncios ficam em `ad-interests.json` (0600),
sem migrar escolhas de notícias. Com anúncios ligados, o CLI solicita um lote
com corpo vazio; verifica assinatura e expiração e escolhe localmente por
interesses, terminal, idioma e hora. Campanhas com país exigido não casam sem
país fornecido; o CLI não coleta país. O cap por campanha fica em `ad-caps.json`
(0600) e reinicia ao apagar o arquivo. Com lote ausente ou desativado usa o
fluxo genérico anterior. O protótipo só roda no rodapé, não na skin do jogo;
não envia impressão ou clique do candidato, não fatura e não gera ganho.
O destino, o IP e outros sinais ainda podem permitir inferências. O comando
`clear` mantém o comportamento histórico de limpar notícias quando não há
arquivo de interesses de anúncios.

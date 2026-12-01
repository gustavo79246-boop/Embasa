# ColetaSegura · Embasa (versão completa)

App de coleta de amostras de água com **login por verificação facial**, dados no **MongoDB local**, **painel de dashboards** com comparativos e **exportação para Excel** com gráficos nativos.

```
Embasa-main/
├── coleta-segura/   Front-end Angular (as 12 telas originais + login facial, painel, equipe)
└── servidor/        API Node.js + Express + MongoDB (auth, biometria, coletas, analytics, Excel)
```

## Requisitos
- Node.js 20 ou superior
- MongoDB Community rodando localmente (porta padrão 27017). Teste: `mongosh` deve conectar.

## Como rodar (desenvolvimento)

```bash
npm run instalar        # instala servidor e front
# 1) MongoDB ligado (serviço do Windows / brew services start mongodb-community / sudo systemctl start mongod)
npm run servidor        # terminal A: API em http://localhost:3000 (cria o banco e os dados de demonstração se estiver vazio)
npm run front           # terminal B: app em http://localhost:4200 (já faz proxy de /api para a API)
```

Abra **http://localhost:4200** (a câmera só funciona em `localhost` ou HTTPS).

### Como rodar (produção, um único processo)
```bash
npm run producao        # compila o Angular e o servidor entrega tudo em http://localhost:3000
```

### Contas de demonstração (senha `embasa123` — troque em Perfil → Alterar senha)
| Matrícula | Nome | Papel |
|---|---|---|
| 100200 | Marina Oliveira | Gestor (vê tudo, tem Equipe e filtro por técnico) |
| 204871 | João Santos | Técnico |
| 204915 · 205233 · 205610 | Carla, Rafael, Luciana | Técnicos |

No **primeiro acesso** de cada pessoa o app pede o **cadastro do rosto**; nas próximas, a **verificação**.
Para recomeçar do zero: `npm run seed` (apaga e recria ~90 dias de coletas fictícias, com "histórias" para o painel: queda de cloro em Itapuã, turbidez subindo em Cajazeiras, picos de pH na ETE Jaguaribe).

## Verificação facial — como funciona
1. **Senha** (passo 1) → o servidor devolve um token parcial de 5 min, que **não acessa nenhum dado**.
2. **Rosto** (passo 2), no navegador, com [face-api.js](https://github.com/vladmandic/face-api) (TensorFlow.js; modelos servidos localmente em `/models`):
   - o servidor sorteia um **desafio de presença** de uso único (piscar, virar à esquerda ou à direita) — evita foto parada;
   - depois do desafio o app calcula o **descritor facial** (128 números) olhando de frente;
   - o servidor compara com o cadastrado (distância euclidiana ≤ **0,5**, ajustável em `FACE_LIMIAR`).
3. Só então emite o token de sessão (8 h), que carrega a distância e o horário da verificação. **Cada coleta registrada guarda essa confirmação** (`verificacaoFacial`) → rastreabilidade de quem coletou.

Duas formas de pular a câmera, sem mexer uma na outra:

- **Chave mestra** (recomendado — mantém o rosto obrigatório para todo mundo que não a conhece): defina `FACE_CHAVE_MESTRA` ao iniciar o servidor (ex.: `FACE_CHAVE_MESTRA=segredo-123 npm run servidor`; no PowerShell: `$env:FACE_CHAVE_MESTRA="segredo-123"; npm run servidor`). Na tela de login, clique em **"Tenho uma chave mestra"**, digite a matrícula, a senha e essa chave: entra em **qualquer conta**, sem cadastrar nem verificar o rosto. Quem não souber a chave continua passando pelo fluxo normal com a câmera. A coleta feita assim fica registrada sem verificação facial, e o login fica na auditoria como `login-chave-mestra`.
- **Desligar para todo mundo** (só para demonstração sem câmera nenhuma): `FACE_OBRIGATORIA=false`. O login passa a pedir só a senha para qualquer pessoa; a auditoria registra `login-sem-face`.

Guarde a chave mestra como faria com uma senha de administrador — quem a tiver acessa qualquer conta sem o rosto. **Nenhum dos dois modos deve ir para produção.**

Segurança e privacidade:
- **Nenhuma imagem sai do aparelho nem é guardada**; só o descritor numérico (dado pessoal sensível pela LGPD: defina base legal, retenção e quem acessa antes de usar em produção).
- 5 senhas erradas ou 5 rostos recusados → bloqueio de 5 min. Eventos ficam na coleção `auditoria` (sem biometria).
- Só com a senha não se troca um rosto já cadastrado; recadastro exige sessão verificada e o **mesmo rosto**. Troca de pessoa: gestor em **Equipe → Resetar rosto**.
- Limitação honesta: o desafio de presença é conferido no navegador. É uma barreira contra foto/tela simples, **não** um antifraude biométrico certificado. Para risco alto, adicione detecção de ataque de apresentação no servidor ou um serviço especializado.

## Cadastro de técnicos e gestores

Em **Equipe**, o gestor:

- **Adiciona pessoas** (`POST /api/equipe`): tipo (técnico ou gestor), nome, matrícula (única; há botão "Sugerir"), e-mail (único), função, unidade, setor e base. A **senha** é definida pelo gestor ou gerada pelo servidor. Só o hash fica guardado.
- **Define a senha de alguém** (`POST /api/equipe/:id/senha`), por exemplo quando a pessoa esquece. A pessoa vê um aviso para trocá-la em Perfil.
- **Cadastra o rosto de outra pessoa** (`POST /api/equipe/:id/cadastrar-face`) com a pessoa diante da câmera do gestor. Só vale para quem ainda não tem rosto (para trocar, resetar antes) e usa o desafio de presença do gestor. A verificação contínua do gestor fica em pausa durante o cadastro.

Tudo fica na auditoria (`usuario-criado`, `senha-redefinida-por-gestor`, `face-cadastrada-por-gestor`), sem senhas.

## Painel e Excel
- **Painel** (menu Painel): filtros por período (7/30/90 dias ou datas), tipo, ponto, técnico (gestor) e parâmetro. Mostra KPIs com variação vs. período anterior, achados automáticos (reincidência, tendências de cloro/turbidez/pH, pontos sem coleta), coletas por dia atual x anterior, parâmetro no tempo com faixa de referência, conformidade por tipo, horário das coletas, **índice de risco por ponto**, comparativo entre técnicos, **mapa de calor semanal**, **comparador de 2 a 4 pontos** e tabela detalhada. Botão **Imprimir / PDF**.
- **Baixar Excel** (respeita os filtros e o papel do usuário): abas *Resumo* (KPIs atual x anterior, achados, 4 gráficos), *Série diária* (2 gráficos), *Por ponto* (gráfico de risco, escalas de cor), *Por tipo*, *Por técnico*, *Mapa de calor*, *Coletas* (base com filtros) e *Referências*. Os totais são **fórmulas** (COUNTIFS/AVERAGEIFS) ligadas à aba *Coletas* e os gráficos são nativos do Excel.
- Técnicos só enxergam as próprias coletas, no painel e no Excel.

## API (resumo)
| Rota | Quem | O quê |
|---|---|---|
| `POST /api/auth/login` · `GET /api/auth/face/desafio` · `POST /api/auth/face/verificar` · `POST /api/auth/face/cadastrar` | público / token parcial | fluxo de login |
| `GET /api/auth/eu` · `POST /api/auth/senha` · `POST /api/auth/sair` | sessão | perfil |
| `GET /api/pontos` · `GET/POST /api/coletas` · `GET /api/coletas/:id` | sessão | dados de campo |
| `GET /api/dashboard` · `GET /api/dashboard/comparar` · `GET /api/exportar/excel` | sessão | painel e Excel |
| `GET /api/equipe` · `POST /api/equipe/:id/resetar-face` · `POST /api/equipe/:id/ativo` | gestor | equipe |

Coleções no MongoDB (`coletasegura`): `usuarios`, `pontos`, `coletas`, `contadores` (código da amostra sem colisão), `auditoria`, `desafios`.

## Logo
`shared/logo.ts` é uma marca original (gota d'água + confirmação, nos tons de azul/verde-água do app) usada no menu lateral e na tela de login. **Não é a marca registrada da Embasa** — se vocês tiverem autorização para usar o logotipo oficial, basta trocar o SVG desse arquivo (e `public/favicon.svg`) pelo arquivo oficial.

## Painel: relatório sob demanda
O Painel agora mostra só os filtros até você clicar em **Gerar relatório**. Depois de gerado, os indicadores, gráficos, comparativos e a tabela aparecem, e mudar um filtro atualiza tudo automaticamente (sem precisar clicar de novo) — "Atualizar relatório" força uma nova busca manual. Isso evita carregar gráficos pesados antes de a pessoa escolher o que quer ver.

## Verificação facial com animações
A câmera agora tem uma linha de varredura contínua enquanto procura o rosto, um "ping" ao redor da moldura a cada amostra capturada, e um ícone de confirmação (✓) com animação de entrada enquanto a verificação é enviada ao servidor — além da borda que já mudava de cor conforme a etapa (laranja = aguardando o desafio, verde = capturando).

## Águas do mapa (OpenStreetMap / Overpass API)
No menu **Mapa**, o painel lateral "Águas (OpenStreetMap)" deixa:
- **Buscar águas na área visível**: consulta a Overpass API por rios, riachos, lagos e reservatórios com nome dentro do que está na tela do mapa (aparecem com contorno tracejado, ainda não marcados).
- **Buscar por nome**: procura um rio/lago específico numa área maior ao redor de Salvador, mesmo que não esteja visível no mapa no momento.
- **Marcar**: salva a água encontrada (rio, riacho, lago ou reservatório real do OpenStreetMap) no MongoDB (coleção `aguas`), com contorno sólido e visível para **toda a equipe**. Só quem marcou (ou o gestor) pode remover.
- **A marcação já cria o ponto de coleta**: ao marcar uma água real, o servidor gera na mesma hora um ponto na coleção `pontos` (código `SSA-OSM-###`, tipo "bruta", coordenadas exatas do OpenStreetMap), que aparece de imediato no roteiro, no mapa e na tela de coleta — sem precisar cadastrar o ponto manualmente depois. Marcar o mesmo rio de novo não duplica o ponto (identificado pelo id do OpenStreetMap).

A busca roda inteiramente no navegador de cada pessoa (o servidor só guarda o que é marcado); por isso o Content-Security-Policy libera `connect-src` para `overpass-api.de` e seu espelho `overpass.kumi.systems`. Sem internet, a busca falha normalmente (mensagem na tela), mas o restante do app continua funcionando.

## Configuração (variáveis de ambiente do servidor)
`MONGO_URI` (padrão `mongodb://127.0.0.1:27017`), `MONGO_DB` (`coletasegura`), `PORT` (3000), `JWT_SECRET` (se vazio, gera `servidor/.jwt-secret`), `FACE_LIMIAR` (0,5), `TOKEN_HORAS` (8), `FACE_OBRIGATORIA` (`false` pula o rosto; só para desenvolvimento).

## Testes
`npm test` — 15 testes da API (login, biometria, escopo por papel, coletas, painel, Excel) + 6 da matemática facial.

## O que ainda é simulado / próximos passos
- Faixas de referência são de exemplo (Portaria 888/2021, CONAMA 430/2011): validar com o laboratório.
- Recuperação de senha só registra o pedido (falta integrar e-mail).
- Fotos do local ainda não são enviadas ao servidor; etapa offline (PWA + IndexedDB) continua como descrito no README original do front.
- Em produção: HTTPS (obrigatório para câmera fora do localhost), `JWT_SECRET` próprio, senhas novas e MongoDB com autenticação.

<div align="center">

# 🌐 clone-sites

### Painel web que clona uma página inteira e mostra tudo acontecendo ao vivo, num mini-terminal.

![Node.js](https://img.shields.io/badge/Node.js-18%2B-3ddc84?style=flat-square&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.x-3e8ef7?style=flat-square&logo=express&logoColor=white)
![EJS](https://img.shields.io/badge/EJS-templates-f5c438?style=flat-square)
![SSE](https://img.shields.io/badge/Realtime-Server--Sent%20Events-9b8cff?style=flat-square)
![Licença](https://img.shields.io/badge/uso-responsável-ff5c5c?style=flat-square)

**[Como usar](#-como-usar) · [Como funciona](#%EF%B8%8F-como-funciona-por-baixo) · [Estrutura](#-estrutura-do-projeto) · [Eventos ao vivo](#-eventos-transmitidos-em-tempo-real) · [O que não faz](#-o-que-não-faz-de-propósito) · [Uso responsável](#%EF%B8%8F-use-com-responsabilidade)**

</div>

---

## 📖 O que é

`clone-sites` baixa uma página web — HTML, CSS, JavaScript, imagens e
fontes — e organiza tudo em pastas prontas pra abrir offline no seu
navegador, sem depender de internet. É útil pra:

- guardar uma referência visual de um projeto seu ou de um cliente;
- fazer backup de uma landing page antes de uma reforma;
- estudar como um site foi montado, offline, com os arquivos reais em mãos.

A versão 3.0 troca o terminal de linha de comando por um **painel
web bonito e interativo**: você cola a URL, aperta um botão, e assiste
o processo inteiro rodando em tempo real — cada arquivo aparecendo na
tela conforme é baixado — até o `.zip` final ficar pronto pra baixar.

<br>

## ✨ Funcionalidades

| | |
|---|---|
| 🔗 **Entrada simples** | Cole a URL, clique em **Iniciar** — sem configuração. |
| 🖥️ **Mini-terminal ao vivo** | Cada etapa do processo aparece na hora, com log colorido (igual um terminal de verdade). |
| 📋 **Manifesto de arquivos** | Lista em tempo real de cada CSS/JS/imagem/fonte baixado, com ✔ ou ✘. |
| 📊 **Barra de progresso** | Acompanha quantos arquivos já foram processados, com sucesso e falhas separados. |
| 🗂️ **Organização automática** | Tudo salvo em `assets/css`, `assets/js`, `assets/img`, `assets/fonts`. |
| 🔧 **HTML corrigido** | Os caminhos do `index.html` salvo já apontam pros arquivos locais — abre offline sem quebrar. |
| 📦 **Download em `.zip`** | Ao final, um botão de download aparece automaticamente no painel. |
| 🧯 **Resiliente a falhas** | Se um arquivo não baixar, o processo não trava — ele pula e segue, mostrando o que falhou. |
| ⌨️ **CLI ainda disponível** | Quem preferir terminal puro pode rodar `npm run cli`. |

<br>

## 🚀 Como usar

### Pré-requisitos

- [Node.js](https://nodejs.org) 18 ou mais recente
- npm (já vem junto com o Node)

### Passo a passo

```bash
# 1. instale as dependências
npm install

# 2. suba o painel
npm start
```

Depois é só:

1. Abrir **http://localhost:3000** no navegador.
2. Colar a URL da página que você quer clonar.
3. Clicar em **Iniciar ▸**.
4. Acompanhar o mini-terminal — ele mostra cada etapa e cada arquivo em tempo real.
5. Quando aparecer **⬇ baixar .zip**, é só clicar pra salvar o resultado no seu computador.

> 💡 **Prefere terminal puro?** Rode `npm run cli` — a versão original
> em linha de comando continua funcionando, sem precisar do navegador.

<br>

## ⚙️ Como funciona por baixo

```
 Navegador                    server.mjs                    lib/cloner.mjs
┌──────────────┐   URL      ┌──────────────────┐   emit()   ┌────────────────────┐
│  painel web   │ ─────────▶│  rota /api/       │◀───────────│  motor de           │
│ (EJS + JS)    │            │  clone-stream     │            │  clonagem           │
│               │◀───────────│  (Server-Sent     │            │  (axios + archiver) │
│  atualiza o   │  eventos   │   Events)         │            │                     │
│  terminal e   │  em tempo  └──────────────────┘            └────────┬────────────┘
│  o manifesto  │  real                                                │
└──────┬────────┘                                             baixa HTML, CSS, JS,
       │                                                       imagens, fontes e
       │  clique em "baixar .zip"                              gera o .zip
       ▼
┌──────────────────┐
│ GET /api/download │  →  entrega o .zip salvo em output/
└──────────────────┘
```

1. Você cola a URL e clica em **Iniciar**. O navegador abre uma
   conexão **SSE** (Server-Sent Events) com `GET /api/clone-stream`.
2. `server.mjs` chama o motor de clonagem (`lib/cloner.mjs`), passando
   uma função `emit()`.
3. Conforme o motor baixa cada arquivo, ele chama `emit()` — o servidor
   repassa cada evento pro navegador **na hora**, sem precisar recarregar
   a página.
4. O JavaScript do painel (`public/js/app.js`) recebe cada evento e
   atualiza o terminal, o manifesto de arquivos e a barra de progresso
   ao vivo.
5. Ao terminar, o motor compacta tudo em `.zip` e emite o evento
   `complete` — o painel libera o botão de download, que baixa o
   arquivo pela rota `GET /api/download/:file`.

<br>

## 📁 Estrutura do projeto

```
clone-sites-project/
├── server.mjs              # servidor Express + rotas + streaming SSE
├── clone-sites.mjs         # versão original em linha de comando (npm run cli)
├── package.json
│
├── lib/
│   └── cloner.mjs          # motor de clonagem — baixa e organiza os arquivos
│
├── views/
│   └── index.ejs           # a página do painel
│
├── public/
│   ├── css/style.css       # visual do painel (tema terminal)
│   └── js/app.js           # conexão SSE + atualização do painel ao vivo
│
└── output/                 # onde as pastas clonadas e os .zip são salvos
```

<br>

## 🔌 Rotas da API

| Método | Rota | O que faz |
|---|---|---|
| `GET` | `/` | Renderiza o painel principal (`views/index.ejs`). |
| `GET` | `/api/clone-stream?url=...` | Inicia a clonagem e transmite os eventos em tempo real via SSE. |
| `GET` | `/api/download/:file` | Entrega o `.zip` gerado pra download. |

<br>

## 📡 Eventos transmitidos em tempo real

Cada linha que aparece no painel vem de um desses eventos, emitidos
pelo motor de clonagem e recebidos ao vivo pelo navegador:

| Evento | Quando acontece | O que o painel faz |
|---|---|---|
| `step` | Início de uma nova etapa (ex: "Baixando CSS...") | Mostra uma linha roxa no terminal. |
| `info` | Informação geral (ex: estrutura de pastas criada) | Mostra uma linha azul no terminal. |
| `file` | Um arquivo terminou de baixar (com sucesso ou falha) | Adiciona uma linha no manifesto (✔ ou ✘). |
| `progress` | Contagem atualizada de arquivos | Atualiza a barra de progresso. |
| `success` | Uma etapa importante terminou bem | Mostra uma linha verde no terminal. |
| `warn` | Algo opcional não foi encontrado (ex: sem favicon) | Mostra uma linha amarela no terminal. |
| `error` | Uma etapa falhou | Mostra uma linha vermelha no terminal. |
| `complete` | Processo inteiro terminou | Libera o botão **baixar .zip**. |
| `fatal` | Erro que interrompeu o processo | Encerra a conexão e reabilita o botão **Iniciar**. |

<br>

## 🚫 O que NÃO faz (de propósito)

- **Não baixa o site inteiro sozinho.** Funciona só na página que
  você informar — não rastreia nem segue links pra outras páginas
  automaticamente. Isso é intencional: uma ferramenta que varre um
  domínio inteiro é o mesmo formato usado pra criar clones de
  phishing de sites de terceiros.
- **Não existe forma de baixar o código do servidor** (back-end de
  terceiros, como `app.js` ou `server.js` de outro site). Isso nunca
  é enviado ao navegador — não é uma limitação da ferramenta, é como
  a web funciona.

<br>

## 🛠️ Solução de problemas

| Sintoma | Provável causa |
|---|---|
| "URL inválida ou mal formatada" | Confira se a URL começa com `http://` ou `https://`. |
| Vários arquivos aparecem com ✘ no manifesto | O site pode estar bloqueando requisições automatizadas, ou os arquivos exigem login/autenticação — nesse caso eles não podem ser baixados. |
| O painel trava em "clonando..." | Confira se o site de origem está no ar; timeouts de 15s são aplicados por arquivo. |
| Porta 3000 já em uso | Rode com outra porta: `PORT=4000 npm start`. |

<br>

## ⚖️ Use com responsabilidade

Essa ferramenta é pra **arquivar ou fazer backup de páginas que você
tem autorização de copiar** — seu próprio site, um projeto seu, uma
referência pessoal. Respeite direitos autorais, termos de uso e a
legislação aplicável antes de clonar sites de terceiros.

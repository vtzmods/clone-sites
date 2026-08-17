import axios from "axios"
import fs from "fs"
import path from "path"
import readline from "readline"
import archiver from "archiver"
import { fileURLToPath } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// ============================================================
//  CLONE-SITES — salva uma página (HTML + CSS + JS + imagens +
//  fontes) de forma organizada, pronta pra visualizar offline.
// ============================================================

const cores = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",

  branco: "\x1b[37m",
  cinza: "\x1b[90m",
  verde: "\x1b[32m",
  verdeClaro: "\x1b[92m",
  vermelho: "\x1b[31m",
  amarelo: "\x1b[33m",
  cyan: "\x1b[36m",
  cyanClaro: "\x1b[96m",
  azul: "\x1b[34m",
  azulClaro: "\x1b[94m",
  magenta: "\x1b[35m",

  bgVerde: "\x1b[42m",
  bgVermelho: "\x1b[41m",
  bgAzul: "\x1b[44m",
  bgCyan: "\x1b[46m",
  bgMagenta: "\x1b[45m"
}

const log = {
  info: (msg) => console.log(`${cores.bgAzul}${cores.branco}${cores.bold} INFO ${cores.reset} ${cores.azulClaro}${msg}${cores.reset}`),
  success: (msg) => console.log(`${cores.bgVerde}${cores.branco}${cores.bold}  OK  ${cores.reset} ${cores.verdeClaro}${msg}${cores.reset}`),
  error: (msg) => console.log(`${cores.bgVermelho}${cores.branco}${cores.bold} ERRO ${cores.reset} ${cores.vermelho}${msg}${cores.reset}`),
  warn: (msg) => console.log(`${cores.bgCyan}${cores.branco}${cores.bold} AVISO ${cores.reset} ${cores.cyanClaro}${msg}${cores.reset}`),
  step: (msg) => console.log(`${cores.magenta}${cores.bold}➜${cores.reset} ${cores.branco}${msg}${cores.reset}`),
  item: (ok, msg) => console.log(ok
    ? `  ${cores.verde}✔${cores.reset} ${cores.dim}${msg}${cores.reset}`
    : `  ${cores.vermelho}✘${cores.reset} ${cores.dim}${msg}${cores.reset}`)
}

function banner() {
  const linha = "─".repeat(50)
  console.log(`${cores.cyan}${cores.bold}┌${linha}┐${cores.reset}`)
  console.log(`${cores.cyan}${cores.bold}│${cores.reset}${cores.bgCyan}${cores.branco}${cores.bold}                CLONE-SITES  v2.0                ${cores.reset}${cores.cyan}${cores.bold}│${cores.reset}`)
  console.log(`${cores.cyan}${cores.bold}│${cores.reset}  ${cores.dim}Salva uma página com todos os seus assets${cores.reset}       ${cores.cyan}${cores.bold}│${cores.reset}`)
  console.log(`${cores.cyan}${cores.bold}└${linha}┘${cores.reset}\n`)
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
function perguntar(p) {
  return new Promise((r) => rl.question(`${cores.azulClaro}${p}${cores.reset}`, r))
}

function isValidUrl(url) {
  try { new URL(url); return true } catch { return false }
}

function getDomain(url) {
  return new URL(url).hostname.replace("www.", "")
}

function sanitizeFileName(nome) {
  return nome.replace(/[<>:"|?*\x00-\x1F]/g, "_").slice(0, 150)
}

function getFileName(fileUrl, fallback) {
  try {
    const urlObj = new URL(fileUrl)
    let nome = path.basename(urlObj.pathname)
    nome = nome.split("?")[0].split("#")[0]
    if (!nome || !nome.includes(".")) return fallback
    return sanitizeFileName(nome)
  } catch {
    return fallback
  }
}

/** Evita sobrescrever arquivos com nomes repetidos (ex: vários "logo.png" de origens diferentes). */
function nomeUnico(pasta, nome) {
  let candidato = nome
  let contador = 1
  const ext = path.extname(nome)
  const base = path.basename(nome, ext)
  while (fs.existsSync(path.join(pasta, candidato))) {
    candidato = `${base}-${contador}${ext}`
    contador++
  }
  return candidato
}

const stats = { ok: 0, falha: 0, total: 0 }

async function baixarArquivo(url, caminho, tentativas = 2) {
  stats.total++
  for (let i = 0; i <= tentativas; i++) {
    try {
      const res = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: 15000,
        headers: { "User-Agent": "Mozilla/5.0 (clone-sites)" }
      })
      fs.writeFileSync(caminho, res.data)
      stats.ok++
      log.item(true, path.basename(caminho))
      return { ok: true, caminho }
    } catch (err) {
      if (i === tentativas) {
        stats.falha++
        log.item(false, `${path.basename(caminho)} ${cores.cinza}(${err.code || err.message})${cores.reset}`)
        return { ok: false }
      }
    }
  }
}

/** Baixa vários arquivos ao mesmo tempo, em lotes, sem travar se algum falhar. */
async function baixarEmLote(lista, concorrencia = 6) {
  const fila = [...lista]
  const executores = Array.from({ length: concorrencia }, async () => {
    while (fila.length) {
      const tarefa = fila.shift()
      if (tarefa) await tarefa()
    }
  })
  await Promise.all(executores)
}

function resolveUrl(possivelUrl, baseUrl) {
  try {
    if (possivelUrl.startsWith("data:")) return null
    return possivelUrl.startsWith("http") ? possivelUrl : new URL(possivelUrl, baseUrl).href
  } catch {
    return null
  }
}

/** Extrai referências de fonte/imagem de dentro de um CSS (url(...)). */
function extrairUrlsDoCss(cssTexto, cssUrl) {
  const encontrados = []
  const regex = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi
  let m
  while ((m = regex.exec(cssTexto)) !== null) {
    const resolved = resolveUrl(m[1], cssUrl)
    if (resolved) encontrados.push(resolved)
  }
  return encontrados
}

async function main() {
  console.clear()
  banner()

  const url = await perguntar("🔗  URL da página: ")

  if (!isValidUrl(url)) {
    log.error("URL inválida ou mal formatada.")
    rl.close()
    return
  }

  log.step("Conectando e baixando o HTML da página...")

  let html
  try {
    const res = await axios.get(url, {
      timeout: 15000,
      headers: { "User-Agent": "Mozilla/5.0 (clone-sites)" }
    })
    html = res.data
  } catch (err) {
    log.error(`Não foi possível acessar a URL: ${err.message}`)
    rl.close()
    return
  }

  const domain = getDomain(url)
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const base = path.join(__dirname, "output", `${domain}_${timestamp}`)

  const pastas = {
    css: path.join(base, "assets", "css"),
    js: path.join(base, "assets", "js"),
    img: path.join(base, "assets", "img"),
    fonts: path.join(base, "assets", "fonts")
  }

  log.step("Criando estrutura de pastas...")
  ;[base, ...Object.values(pastas)].forEach((p) => fs.mkdirSync(p, { recursive: true }))
  log.item(true, `output/${domain}_${timestamp}/`)
  log.item(true, "  ├─ assets/css")
  log.item(true, "  ├─ assets/js")
  log.item(true, "  ├─ assets/img")
  log.item(true, "  └─ assets/fonts")

  // ===== Coleta de referências no HTML =====
  const cssMatches = [...html.matchAll(/<link[^>]+href=["']([^"']+\.css[^"']*)["'][^>]*>/gi)]
  const jsMatches = [...html.matchAll(/<script[^>]+src=["']([^"']+\.js[^"']*)["']/gi)]
  const imgMatches = [
    ...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi),
    ...html.matchAll(/<source[^>]+srcset=["']([^"'\s]+)/gi)
  ]
  const faviconMatch = html.match(/<link[^>]+rel=["'](?:shortcut icon|icon)["'][^>]+href=["']([^"']+)["']/i)
  const ogMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
  const twitterMatch = html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)

  console.log("")
  log.step(`Encontrados: ${cssMatches.length} CSS · ${jsMatches.length} JS · ${imgMatches.length} imagens`)
  console.log("")

  // Mapa "URL original -> caminho local" pra depois corrigir o HTML final
  const mapaLocal = new Map()

  // ===== CSS (e, dentro de cada CSS, fontes/imagens referenciadas) =====
  if (cssMatches.length) {
    log.step("Baixando CSS...")
    const tarefasCss = cssMatches.map((m) => async () => {
      const fileUrl = resolveUrl(m[1], url)
      if (!fileUrl) return
      const nome = nomeUnico(pastas.css, getFileName(fileUrl, "style.css"))
      const destino = path.join(pastas.css, nome)
      const resultado = await baixarArquivo(fileUrl, destino)
      if (resultado?.ok) {
        mapaLocal.set(m[1], `assets/css/${nome}`)
        try {
          const cssTexto = fs.readFileSync(destino, "utf8")
          const subRefs = extrairUrlsDoCss(cssTexto, fileUrl)
          for (const subUrl of subRefs) {
            const destinoTipo = /\.(woff2?|ttf|otf|eot)(\?|$)/i.test(subUrl) ? pastas.fonts : pastas.img
            const subNome = nomeUnico(destinoTipo, getFileName(subUrl, "recurso"))
            await baixarArquivo(subUrl, path.join(destinoTipo, subNome))
          }
        } catch { /* CSS não pôde ser relido, segue o baile */ }
      }
    })
    await baixarEmLote(tarefasCss)
    console.log("")
  }

  // ===== JS =====
  if (jsMatches.length) {
    log.step("Baixando JavaScript...")
    const tarefasJs = jsMatches.map((m) => async () => {
      const fileUrl = resolveUrl(m[1], url)
      if (!fileUrl) return
      const nome = nomeUnico(pastas.js, getFileName(fileUrl, "script.js"))
      const resultado = await baixarArquivo(fileUrl, path.join(pastas.js, nome))
      if (resultado?.ok) mapaLocal.set(m[1], `assets/js/${nome}`)
    })
    await baixarEmLote(tarefasJs)
    console.log("")
  }

  // ===== Imagens =====
  const imagensParaBaixar = imgMatches
    .map((m) => m[1].split(",")[0].trim().split(" ")[0]) // primeira opção de srcset
    .filter(Boolean)

  if (imagensParaBaixar.length) {
    log.step("Baixando imagens...")
    const tarefasImg = imagensParaBaixar.map((original) => async () => {
      const fileUrl = resolveUrl(original, url)
      if (!fileUrl) return
      const nome = nomeUnico(pastas.img, getFileName(fileUrl, "img.jpg"))
      const resultado = await baixarArquivo(fileUrl, path.join(pastas.img, nome))
      if (resultado?.ok) mapaLocal.set(original, `assets/img/${nome}`)
    })
    await baixarEmLote(tarefasImg)
    console.log("")
  }

  // ===== Favicon + imagem de preview (og/twitter) =====
  log.step("Buscando favicon e imagem de preview...")
  if (faviconMatch) {
    const fileUrl = resolveUrl(faviconMatch[1], url)
    if (fileUrl) {
      const nome = nomeUnico(pastas.img, getFileName(fileUrl, "favicon.ico"))
      await baixarArquivo(fileUrl, path.join(pastas.img, nome))
    }
  } else {
    log.item(false, "nenhum favicon declarado no HTML")
  }

  const previewOriginal = ogMatch?.[1] || twitterMatch?.[1]
  if (previewOriginal) {
    const fileUrl = resolveUrl(previewOriginal, url)
    if (fileUrl) {
      const nome = nomeUnico(pastas.img, getFileName(fileUrl, "preview.jpg"))
      await baixarArquivo(fileUrl, path.join(pastas.img, nome))
    }
  } else {
    log.item(false, "nenhuma imagem og:image/twitter:image encontrada")
  }
  console.log("")

  // ===== Corrige os caminhos no HTML pra funcionar offline =====
  log.step("Ajustando caminhos no HTML pra abrir offline...")
  let htmlFinal = html
  for (const [original, local] of mapaLocal.entries()) {
    htmlFinal = htmlFinal.split(`"${original}"`).join(`"${local}"`).split(`'${original}'`).join(`'${local}'`)
  }
  fs.writeFileSync(path.join(base, "index.html"), htmlFinal)
  log.success("index.html salvo e corrigido para uso offline.")

  // ===== Compacta tudo em .zip =====
  console.log("")
  log.step("Compactando em .zip...")
  const zipPath = path.join(__dirname, "output", `${domain}_${timestamp}.zip`)
  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath)
    const archive = archiver("zip", { zlib: { level: 9 } })
    output.on("close", resolve)
    archive.on("error", reject)
    archive.pipe(output)
    archive.directory(base, false)
    archive.finalize()
  })
  log.success(`ZIP criado: output/${domain}_${timestamp}.zip`)

  // ===== Relatório final =====
  console.log("")
  const linha = "─".repeat(50)
  console.log(`${cores.cyan}${cores.bold}┌${linha}┐${cores.reset}`)
  console.log(`${cores.cyan}${cores.bold}│${cores.reset} ${cores.bold}RESUMO${cores.reset}${" ".repeat(42)}${cores.cyan}${cores.bold}│${cores.reset}`)
  console.log(`${cores.cyan}${cores.bold}│${cores.reset} ${cores.verdeClaro}✔ ${stats.ok} arquivo(s) baixado(s) com sucesso${cores.reset}`)
  console.log(`${cores.cyan}${cores.bold}│${cores.reset} ${cores.vermelho}✘ ${stats.falha} arquivo(s) falharam${cores.reset}`)
  console.log(`${cores.cyan}${cores.bold}│${cores.reset} ${cores.dim}📁 output/${domain}_${timestamp}/${cores.reset}`)
  console.log(`${cores.cyan}${cores.bold}└${linha}┘${cores.reset}`)

  rl.close()
}

main()

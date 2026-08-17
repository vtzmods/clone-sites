import axios from "axios"
import fs from "fs"
import path from "path"
import archiver from "archiver"
import { fileURLToPath } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const OUTPUT_DIR = path.join(__dirname, "..", "output")

// ============================================================
//  CLONE-SITES — núcleo de clonagem.
//  Mesma lógica da versão CLI (clone-sites.mjs), mas em vez de
//  imprimir no console, emite eventos — o servidor web repassa
//  cada um pro navegador em tempo real via SSE.
// ============================================================

export function isValidUrl(url) {
  try {
    const u = new URL(url)
    return u.protocol === "http:" || u.protocol === "https:"
  } catch {
    return false
  }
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

function resolveUrl(possivelUrl, baseUrl) {
  try {
    if (possivelUrl.startsWith("data:")) return null
    return possivelUrl.startsWith("http") ? possivelUrl : new URL(possivelUrl, baseUrl).href
  } catch {
    return null
  }
}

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

/**
 * Clona uma página. `emit(evento)` é chamado a cada passo pra a UI
 * acompanhar em tempo real. Retorna { zipName, zipPath, stats }.
 */
export async function cloneSite(url, emit) {
  const stats = { ok: 0, falha: 0, total: 0 }

  async function baixarArquivo(fileUrl, caminho, categoria, tentativas = 2) {
    stats.total++
    for (let i = 0; i <= tentativas; i++) {
      try {
        const res = await axios.get(fileUrl, {
          responseType: "arraybuffer",
          timeout: 15000,
          maxContentLength: 50 * 1024 * 1024,
          headers: { "User-Agent": "Mozilla/5.0 (clone-sites)" }
        })
        fs.writeFileSync(caminho, res.data)
        stats.ok++
        emit({ type: "file", status: "ok", name: path.basename(caminho), categoria })
        emit({ type: "progress", ok: stats.ok, falha: stats.falha, total: stats.total })
        return { ok: true, caminho }
      } catch (err) {
        if (i === tentativas) {
          stats.falha++
          emit({
            type: "file",
            status: "fail",
            name: path.basename(caminho),
            categoria,
            motivo: err.code || err.message
          })
          emit({ type: "progress", ok: stats.ok, falha: stats.falha, total: stats.total })
          return { ok: false }
        }
      }
    }
  }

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

  if (!isValidUrl(url)) {
    emit({ type: "error", msg: "URL inválida ou mal formatada." })
    throw new Error("URL inválida")
  }

  emit({ type: "step", msg: "Conectando e baixando o HTML da página..." })

  let html
  try {
    const res = await axios.get(url, {
      timeout: 15000,
      headers: { "User-Agent": "Mozilla/5.0 (clone-sites)" }
    })
    html = res.data
    if (typeof html !== "string") throw new Error("A resposta não parece ser uma página HTML.")
  } catch (err) {
    emit({ type: "error", msg: `Não foi possível acessar a URL: ${err.message}` })
    throw err
  }

  const domain = getDomain(url)
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const rand = Math.random().toString(36).slice(2, 6)
  const slug = `${sanitizeFileName(domain)}_${timestamp}_${rand}`
  const base = path.join(OUTPUT_DIR, slug)

  const pastas = {
    css: path.join(base, "assets", "css"),
    js: path.join(base, "assets", "js"),
    img: path.join(base, "assets", "img"),
    fonts: path.join(base, "assets", "fonts")
  }

  emit({ type: "step", msg: "Criando estrutura de pastas..." })
  ;[base, ...Object.values(pastas)].forEach((p) => fs.mkdirSync(p, { recursive: true }))
  emit({ type: "info", msg: `output/${slug}/` })
  emit({ type: "info", msg: "  ├─ assets/css" })
  emit({ type: "info", msg: "  ├─ assets/js" })
  emit({ type: "info", msg: "  ├─ assets/img" })
  emit({ type: "info", msg: "  └─ assets/fonts" })

  const cssMatches = [...html.matchAll(/<link[^>]+href=["']([^"']+\.css[^"']*)["'][^>]*>/gi)]
  const jsMatches = [...html.matchAll(/<script[^>]+src=["']([^"']+\.js[^"']*)["']/gi)]
  const imgMatches = [
    ...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi),
    ...html.matchAll(/<source[^>]+srcset=["']([^"'\s]+)/gi)
  ]
  const faviconMatch = html.match(/<link[^>]+rel=["'](?:shortcut icon|icon)["'][^>]+href=["']([^"']+)["']/i)
  const ogMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
  const twitterMatch = html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)

  emit({
    type: "step",
    msg: `Encontrados: ${cssMatches.length} CSS · ${jsMatches.length} JS · ${imgMatches.length} imagens`
  })

  const mapaLocal = new Map()

  if (cssMatches.length) {
    emit({ type: "step", msg: "Baixando CSS..." })
    const tarefasCss = cssMatches.map((m) => async () => {
      const fileUrl = resolveUrl(m[1], url)
      if (!fileUrl) return
      const nome = nomeUnico(pastas.css, getFileName(fileUrl, "style.css"))
      const destino = path.join(pastas.css, nome)
      const resultado = await baixarArquivo(fileUrl, destino, "css")
      if (resultado?.ok) {
        mapaLocal.set(m[1], `assets/css/${nome}`)
        try {
          const cssTexto = fs.readFileSync(destino, "utf8")
          const subRefs = extrairUrlsDoCss(cssTexto, fileUrl)
          for (const subUrl of subRefs) {
            const ehFonte = /\.(woff2?|ttf|otf|eot)(\?|$)/i.test(subUrl)
            const destinoTipo = ehFonte ? pastas.fonts : pastas.img
            const subNome = nomeUnico(destinoTipo, getFileName(subUrl, "recurso"))
            await baixarArquivo(subUrl, path.join(destinoTipo, subNome), ehFonte ? "fonts" : "img")
          }
        } catch {
          /* CSS não pôde ser relido, segue o baile */
        }
      }
    })
    await baixarEmLote(tarefasCss)
  }

  if (jsMatches.length) {
    emit({ type: "step", msg: "Baixando JavaScript..." })
    const tarefasJs = jsMatches.map((m) => async () => {
      const fileUrl = resolveUrl(m[1], url)
      if (!fileUrl) return
      const nome = nomeUnico(pastas.js, getFileName(fileUrl, "script.js"))
      const resultado = await baixarArquivo(fileUrl, path.join(pastas.js, nome), "js")
      if (resultado?.ok) mapaLocal.set(m[1], `assets/js/${nome}`)
    })
    await baixarEmLote(tarefasJs)
  }

  const imagensParaBaixar = imgMatches
    .map((m) => m[1].split(",")[0].trim().split(" ")[0])
    .filter(Boolean)

  if (imagensParaBaixar.length) {
    emit({ type: "step", msg: "Baixando imagens..." })
    const tarefasImg = imagensParaBaixar.map((original) => async () => {
      const fileUrl = resolveUrl(original, url)
      if (!fileUrl) return
      const nome = nomeUnico(pastas.img, getFileName(fileUrl, "img.jpg"))
      const resultado = await baixarArquivo(fileUrl, path.join(pastas.img, nome), "img")
      if (resultado?.ok) mapaLocal.set(original, `assets/img/${nome}`)
    })
    await baixarEmLote(tarefasImg)
  }

  emit({ type: "step", msg: "Buscando favicon e imagem de preview..." })
  if (faviconMatch) {
    const fileUrl = resolveUrl(faviconMatch[1], url)
    if (fileUrl) {
      const nome = nomeUnico(pastas.img, getFileName(fileUrl, "favicon.ico"))
      await baixarArquivo(fileUrl, path.join(pastas.img, nome), "img")
    }
  } else {
    emit({ type: "warn", msg: "nenhum favicon declarado no HTML" })
  }

  const previewOriginal = ogMatch?.[1] || twitterMatch?.[1]
  if (previewOriginal) {
    const fileUrl = resolveUrl(previewOriginal, url)
    if (fileUrl) {
      const nome = nomeUnico(pastas.img, getFileName(fileUrl, "preview.jpg"))
      await baixarArquivo(fileUrl, path.join(pastas.img, nome), "img")
    }
  } else {
    emit({ type: "warn", msg: "nenhuma imagem og:image/twitter:image encontrada" })
  }

  emit({ type: "step", msg: "Ajustando caminhos no HTML pra abrir offline..." })
  let htmlFinal = html
  for (const [original, local] of mapaLocal.entries()) {
    htmlFinal = htmlFinal.split(`"${original}"`).join(`"${local}"`).split(`'${original}'`).join(`'${local}'`)
  }
  fs.writeFileSync(path.join(base, "index.html"), htmlFinal)
  emit({ type: "success", msg: "index.html salvo e corrigido para uso offline." })

  emit({ type: "step", msg: "Compactando em .zip..." })
  const zipName = `${slug}.zip`
  const zipPath = path.join(OUTPUT_DIR, zipName)
  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipPath)
    const archive = archiver("zip", { zlib: { level: 9 } })
    output.on("close", resolve)
    archive.on("error", reject)
    archive.pipe(output)
    archive.directory(base, false)
    archive.finalize()
  })
  emit({ type: "success", msg: `ZIP criado: output/${zipName}` })

  emit({
    type: "complete",
    zipName,
    stats,
    domain
  })

  return { zipName, zipPath, stats }
}

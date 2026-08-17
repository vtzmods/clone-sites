import express from "express"
import path from "path"
import fs from "fs"
import { fileURLToPath } from "url"
import { cloneSite, isValidUrl } from "./lib/cloner.mjs"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const OUTPUT_DIR = path.join(__dirname, "output")
const PORT = process.env.PORT || 3000

const app = express()
app.set("view engine", "ejs")
app.set("views", path.join(__dirname, "views"))
app.use(express.static(path.join(__dirname, "public")))

app.get("/", (req, res) => {
  res.render("index")
})

// Streaming em tempo real (SSE) do processo de clonagem.
app.get("/api/clone-stream", async (req, res) => {
  const url = (req.query.url || "").toString().trim()

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  })
  res.flushHeaders?.()

  const send = (evento) => {
    res.write(`data: ${JSON.stringify(evento)}\n\n`)
  }

  const heartbeat = setInterval(() => res.write(":hb\n\n"), 15000)

  req.on("close", () => clearInterval(heartbeat))

  if (!isValidUrl(url)) {
    send({ type: "error", msg: "URL inválida ou mal formatada." })
    send({ type: "fatal", msg: "Encerrado." })
    clearInterval(heartbeat)
    return res.end()
  }

  try {
    await cloneSite(url, send)
  } catch (err) {
    send({ type: "fatal", msg: err.message || "Falha inesperada." })
  } finally {
    clearInterval(heartbeat)
    res.end()
  }
})

// Download do zip gerado — só permite servir arquivos de dentro de output/.
app.get("/api/download/:file", (req, res) => {
  const file = path.basename(req.params.file)
  if (!file.endsWith(".zip")) return res.status(400).send("Arquivo inválido.")
  const fullPath = path.join(OUTPUT_DIR, file)
  if (!fullPath.startsWith(OUTPUT_DIR) || !fs.existsSync(fullPath)) {
    return res.status(404).send("Arquivo não encontrado.")
  }
  res.download(fullPath, file)
})

app.listen(PORT, () => {
  console.log(`\n  clone-sites rodando em http://localhost:${PORT}\n`)
})

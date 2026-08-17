(() => {
  const form = document.getElementById("cloneForm")
  const urlInput = document.getElementById("urlInput")
  const runBtn = document.getElementById("runBtn")
  const hint = document.getElementById("hint")
  const terminal = document.getElementById("terminal")
  const terminalMeta = document.getElementById("terminalMeta")
  const manifest = document.getElementById("manifest")
  const manifestCount = document.getElementById("manifestCount")
  const statusDot = document.getElementById("statusDot")
  const statusText = document.getElementById("statusText")
  const progressFill = document.getElementById("progressFill")
  const progressLabel = document.getElementById("progressLabel")
  const progressOk = document.getElementById("progressOk")
  const progressFail = document.getElementById("progressFail")
  const downloadBtn = document.getElementById("downloadBtn")
  const clock = document.getElementById("clock")

  let source = null
  let manifestEmptied = false

  function tick() {
    clock.textContent = new Date().toLocaleTimeString("pt-BR", { hour12: false })
  }
  tick()
  setInterval(tick, 1000)

  function setStatus(mode, label) {
    statusDot.className = "status__dot" + (mode ? ` ${mode}` : "")
    statusText.textContent = label
  }

  function scrollBottom(el) {
    el.scrollTop = el.scrollHeight
  }

  const TAGS = {
    step: { cls: "tag--step", label: "➜" },
    info: { cls: "tag--info", label: "i" },
    success: { cls: "tag--ok", label: "OK" },
    warn: { cls: "tag--warn", label: "!" },
    error: { cls: "tag--err", label: "X" }
  }

  function printLine(kind, msg) {
    const tagInfo = TAGS[kind] || TAGS.info
    const row = document.createElement("div")
    row.className = "line"
    row.innerHTML = `<span class="tag ${tagInfo.cls}">${tagInfo.label}</span><span class="msg">${escapeHtml(msg)}</span>`
    terminal.appendChild(row)
    scrollBottom(terminal)
  }

  function escapeHtml(str) {
    const div = document.createElement("div")
    div.textContent = str
    return div.innerHTML
  }

  function addManifestRow({ name, status, categoria, motivo }) {
    if (!manifestEmptied) {
      manifest.innerHTML = ""
      manifestEmptied = true
    }
    const row = document.createElement("div")
    row.className = `mrow ${status}`
    const glyph = status === "ok" ? "✔" : "✘"
    const catLabel = categoria ? categoria : ""
    row.innerHTML = `
      <span class="glyph">${glyph}</span>
      ${catLabel ? `<span class="cat">${catLabel}</span>` : ""}
      <span class="fname" title="${escapeHtml(name)}${motivo ? " — " + escapeHtml(motivo) : ""}">${escapeHtml(name)}</span>
    `
    manifest.appendChild(row)
    scrollBottom(manifest)
    manifestCount.textContent = manifest.querySelectorAll(".mrow").length
  }

  function resetPanel() {
    terminal.innerHTML = ""
    manifest.innerHTML = '<div class="empty">os arquivos baixados aparecem aqui em tempo real.</div>'
    manifestEmptied = false
    manifestCount.textContent = "0"
    progressFill.style.width = "0%"
    progressLabel.textContent = "0 / 0 arquivos"
    progressOk.textContent = "0 ok"
    progressFail.textContent = "0 falhas"
    downloadBtn.classList.remove("show")
    downloadBtn.removeAttribute("href")
    terminalMeta.textContent = ""
  }

  function handleEvent(evento) {
    switch (evento.type) {
      case "step":
        printLine("step", evento.msg)
        break
      case "info":
        printLine("info", evento.msg)
        break
      case "success":
        printLine("success", evento.msg)
        break
      case "warn":
        printLine("warn", evento.msg)
        break
      case "error":
        printLine("error", evento.msg)
        break
      case "file":
        addManifestRow(evento)
        break
      case "progress": {
        const { ok, falha, total } = evento
        const done = ok + falha
        const pct = total ? Math.round((done / total) * 100) : 0
        progressFill.style.width = `${pct}%`
        progressLabel.textContent = `${done} / ${total} arquivos`
        progressOk.textContent = `${ok} ok`
        progressFail.textContent = `${falha} falhas`
        terminalMeta.textContent = `${pct}%`
        break
      }
      case "complete": {
        setStatus("done", "concluído")
        printLine("success", `Pronto! domínio: ${evento.domain} · ${evento.stats.ok} arquivo(s) ok, ${evento.stats.falha} falha(s)`)
        downloadBtn.href = `/api/download/${encodeURIComponent(evento.zipName)}`
        downloadBtn.setAttribute("download", evento.zipName)
        downloadBtn.classList.add("show")
        runBtn.disabled = false
        break
      }
      case "fatal":
        setStatus("err", "erro")
        if (evento.msg) printLine("error", evento.msg)
        runBtn.disabled = false
        break
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault()
    const url = urlInput.value.trim()
    if (!url) return

    let parsed
    try {
      parsed = new URL(url)
      if (!/^https?:$/.test(parsed.protocol)) throw new Error()
    } catch {
      hint.textContent = "URL inválida — inclua http:// ou https://"
      hint.classList.add("error")
      return
    }
    hint.classList.remove("error")
    hint.textContent = "clonando... acompanhe o terminal abaixo."

    if (source) source.close()
    resetPanel()
    runBtn.disabled = true
    setStatus("busy", "clonando")
    printLine("info", `alvo: ${url}`)

    source = new EventSource(`/api/clone-stream?url=${encodeURIComponent(url)}`)
    source.onmessage = (msg) => {
      try {
        handleEvent(JSON.parse(msg.data))
      } catch {
        /* ignora linhas de heartbeat */
      }
    }
    source.onerror = () => {
      if (runBtn.disabled) {
        setStatus("err", "conexão perdida")
        printLine("error", "Conexão com o servidor foi interrompida.")
        runBtn.disabled = false
      }
      source.close()
    }
  })
})()

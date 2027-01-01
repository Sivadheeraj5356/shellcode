import { providers, endpoint, api } from './providers.js'

const $ = id => document.getElementById(id)
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls })

function button(text, action, cls = '') {
  const b = el('button', text, cls)
  b.type = 'button'
  b.onclick = action
  return b
}

const local = location.hostname === '127.0.0.1' && location.hash.startsWith('#session=')
const token = local ? location.hash.slice(9) : ''
if (local) history.replaceState(null, '', location.pathname)

let cloudOnline = false
let proxyAvailable = false

const HARNESSES = [
  { id: 'shellcode', name: 'Shellcode Auto', short: 'Shellcode' },
  { id: 'claude-code', name: 'Claude Code', short: 'Claude Code' },
  { id: 'codex', name: 'Codex', short: 'Codex' },
  { id: 'antigravity', name: 'Antigravity', short: 'Antigravity' },
  { id: 'opencode', name: 'OpenCode', short: 'OpenCode' },
  { id: 'cursor', name: 'Cursor', short: 'Cursor' },
  { id: 'gemini-cli', name: 'Gemini CLI', short: 'Gemini CLI' },
  { id: 'aider', name: 'Aider', short: 'Aider' }
]

const STARTERS = {
  edit: 'Add a per-model failure cooldown (exponential backoff, 1m to 60m) to src/router.ts and update src/app.ts to use it.',
  debug: 'Review src/router.ts for edge cases or bugs in task complexity scoring and propose a minimal surgical patch.',
  tests: 'Create a new file src/router.test.ts with focused unit tests covering light, standard, and heavy routing boundary cases.'
}

// Virtual in-browser project workspace
const files = new Map([
  ['src/router.ts', `export type Tier = 'light' | 'standard' | 'heavy'\n\nexport function scoreTask(prompt: string): { tier: Tier; score: number } {\n  let score = 0\n  if (/refactor|race condition|architect|security/i.test(prompt)) score += 2\n  if (/rename|typo|format|comment/i.test(prompt)) score -= 2\n  const tier: Tier = score >= 2 ? 'heavy' : score <= -1 ? 'light' : 'standard'\n  return { tier, score }\n}\n`],
  ['src/app.ts', `import { scoreTask } from './router'\n\nexport function selectModel(prompt: string) {\n  const { tier } = scoreTask(prompt)\n  if (tier === 'light') return '@cf/meta/llama-3.1-8b-instruct-fast'\n  if (tier === 'heavy') return '@cf/meta/llama-3.3-70b-instruct-fp8-fast'\n  return '@cf/qwen/qwen2.5-coder-32b-instruct'\n}\n`],
  ['README.md', `# Demo Workspace\n\nEdit these files directly or ask any harness (Shellcode, Claude Code, Codex, Antigravity, OpenCode) to modify them.\n`]
])

let activeFile = 'src/router.ts'
let activeHarness = HARNESSES[0]
const profiles = new Map()
let active = providers[0] // defaults to Cloud Free; falls back cleanly if static-only
let threads = []
let current
let busy = false
let worker
let downloaded = false
let abort
let whichTab = 0

const HEAVY_WORDS = /\b(refactor|architect\w*|redesign|migrat\w+|race condition|deadlock|concurren\w+|security|vulnerab\w+|performance|optimi[sz]e|rewrite|implement (a|an|the)? ?\w+ (system|service|engine|pipeline)|debug|root cause|across (the )?(repo|codebase|files)|multi[- ]file|from scratch|algorithm|schema|end[- ]to[- ]end|audit|whole (project|codebase|app)|entire (project|codebase|app)|distributed|offline|sync\w*|benchmark\w*|query planner|sliding window|idempoten\w+|monolith)\b/i
const LIGHT_WORDS = /\b(typo|rename|format|lint|comment|docstring|explain|what is|what does|summari[sz]e|one[- ]liner|add a log|bump|version|readme|translate|list)\b/i
const MEDIUM_WORDS = /\b(fail\w*|error|bug|broken|why|tests?|crash\w*|exception|regression|investigate|diagnose)\b/i

function scoreTask(prompt) {
  const text = prompt.trim()
  if (!text) return null
  const reasons = []
  let score = 0
  const words = text.split(/\s+/).length
  if (words > 120) { score += 2; reasons.push(`long request (${words} words)`) }
  else if (words > 40) { score += 1; reasons.push(`medium request (${words} words)`) }
  const heavy = text.match(new RegExp(HEAVY_WORDS.source, 'gi'))
  if (heavy) { score += Math.min(3, heavy.length * 2); reasons.push('complex: ' + [...new Set(heavy.map(s => s.toLowerCase()))].join(', ')) }
  const light = text.match(new RegExp(LIGHT_WORDS.source, 'gi'))
  if (words < 8 && !heavy && !MEDIUM_WORDS.test(text)) { score -= 1; reasons.push('short request') }
  else if (light && words < 12) { score -= 1; reasons.push('short request') }
  if (light) { score -= Math.min(2, light.length); reasons.push('simple: ' + [...new Set(light.map(s => s.toLowerCase()))].join(', ')) }
  if (MEDIUM_WORDS.test(text)) { score += 1; reasons.push('diagnosis / testing') }
  if (/```|stack trace|traceback|\bat \S+:\d+/.test(text)) { score += 1; reasons.push('code or stack trace') }
  const tier = score >= 2 ? 'heavy' : score <= -1 ? 'light' : 'standard'
  if (!reasons.length) reasons.push('default tier')
  return { tier, score, reasons }
}

function tierKind(p) {
  if (p.cli) return { label: p.model?.startsWith('opencode/') ? 'FREE CLI' : 'CLI', cls: p.model?.startsWith('opencode/') ? 'free' : 'cli' }
  if (p.id === 'cloud') return { label: 'CLOUD FREE', cls: 'cloud' }
  if (p.id === 'router') return { label: 'FREE', cls: 'free' }
  if (p.id === 'browser' || p.id === 'ollama' || p.id === 'studio') return { label: 'LOCAL', cls: 'local' }
  return { label: 'BYOK', cls: 'byok' }
}

function note(s, info = false) {
  const box = $('notice')
  box.textContent = s
  box.hidden = !s
  box.classList.toggle('is-info', info)
}

const mobile = () => matchMedia('(max-width: 860px)').matches

function setRailOpen(open) {
  $('rail').hidden = !open
  $('scrim').hidden = !(open && mobile())
}

function setFilesOpen(open) {
  $('files-pane').hidden = !open
  $('toggle-files').classList.toggle('is-active', open)
}

setRailOpen(!mobile())
setFilesOpen(!mobile() && matchMedia('(min-width: 1180px)').matches)

$('menu').onclick = () => setRailOpen($('rail').hidden)
$('close').onclick = () => setRailOpen(false)
$('scrim').onclick = () => { setRailOpen(false); if (mobile()) setFilesOpen(false) }
$('toggle-files').onclick = () => setFilesOpen($('files-pane').hidden)

function renderFiles() {
  const list = [...files.keys()]
  $('file-count').textContent = String(list.length)
  if (!files.has(activeFile)) activeFile = list[0] || ''
  $('file-tabs').replaceChildren(...list.map(path =>
    button(path, () => { activeFile = path; renderFiles() }, 'file-tab' + (path === activeFile ? ' active' : ''))
  ))
  $('active-file-path').textContent = activeFile || 'No file selected'
  $('file-editor').value = activeFile ? (files.get(activeFile) ?? '') : ''
  $('file-editor').disabled = !activeFile
  $('delete-file').disabled = !activeFile
}

$('file-editor').oninput = () => {
  if (activeFile) files.set(activeFile, $('file-editor').value)
}

$('new-file').onclick = () => {
  const name = prompt('New file path (e.g. src/utils.ts):')
  if (!name) return
  const clean = name.trim().replace(/^\/+/, '').replace(/\.\./g, '')
  if (!clean) return
  if (!files.has(clean)) files.set(clean, '')
  activeFile = clean
  renderFiles()
  setFilesOpen(true)
  $('file-editor').focus()
}

$('delete-file').onclick = () => {
  if (!activeFile) return
  files.delete(activeFile)
  activeFile = [...files.keys()][0] || ''
  renderFiles()
}

function renderHarnesses() {
  $('harness-list').replaceChildren(...HARNESSES.map(h =>
    button(h.short, () => {
      activeHarness = h
      renderHarnesses()
      $('active-harness-pill').textContent = h.name
      if (mobile()) setRailOpen(false)
    }, 'harness-btn' + (activeHarness.id === h.id ? ' active' : ''))
  ))
  $('active-harness-pill').textContent = activeHarness.name
}

function updateRouteChip() {
  const chip = $('route-chip')
  const res = scoreTask($('ask').value)
  if (!res) { chip.hidden = true; return }
  chip.hidden = false
  chip.textContent = 'route: ' + res.tier
  chip.title = 'Task router score ' + res.score + ' (' + res.reasons.join('; ') + ')'
  chip.className = 'route-chip is-' + res.tier
}

function refresh() {
  const kind = tierKind(active)
  const provBtn = $('provider')
  provBtn.replaceChildren(
    el('span', kind.label, 'tier-tag ' + kind.cls),
    el('span', active.name + (active.model ? ' / ' + active.model : ''), 'provider-name')
  )
  const state = $('state')
  const dot = el('span', '', 'state-dot' + (kind.cls === 'cli' ? ' is-warn' : ''))
  state.replaceChildren(dot, document.createTextNode(active.label))

  $('title').textContent = current.title
  $('home').hidden = current.messages.length > 0
  $('export').disabled = !current.messages.length || busy
  $('delete').disabled = busy

  $('threads').replaceChildren(...threads.map(t => {
    const b = el('button', '', 'thread-item' + (current === t ? ' active' : ''))
    b.type = 'button'
    b.onclick = () => select(t)
    const count = Math.floor(t.messages.length / 2)
    b.append(el('span', t.title, 'thread-item-label'))
    if (count > 0) b.append(el('span', String(count), 'thread-item-count'))
    return b
  }))
}

function copyButton(text, cls = 'msg-copy') {
  return button('Copy', async e => {
    const b = e.currentTarget
    try {
      await navigator.clipboard.writeText(text)
      b.textContent = 'Copied'
      setTimeout(() => { b.textContent = 'Copy' }, 1600)
    } catch { b.textContent = 'Select text' }
  }, cls)
}

function appendInline(parent, text) {
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g
  let last = 0, m
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)))
    const tok = m[0]
    if (tok.startsWith('`')) parent.append(el('code', tok.slice(1, -1), 'inline-code'))
    else parent.append(el('strong', tok.slice(2, -2)))
    last = m.index + tok.length
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)))
}

function renderProse(container, text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let list = null, listType = ''
  const flushList = () => { if (list) { container.append(list); list = null; listType = '' } }
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (!line.trim()) { flushList(); continue }
    const h = line.match(/^#{1,4}\s+(.+)/)
    if (h) { flushList(); const hd = el('h3'); appendInline(hd, h[1]); container.append(hd); continue }
    const ul = line.match(/^\s*[-*]\s+(.+)/)
    if (ul) {
      if (listType !== 'ul') { flushList(); list = el('ul'); listType = 'ul' }
      const li = el('li'); appendInline(li, ul[1]); list.append(li); continue
    }
    const ol = line.match(/^\s*\d+\.\s+(.+)/)
    if (ol) {
      if (listType !== 'ol') { flushList(); list = el('ol'); listType = 'ol' }
      const li = el('li'); appendInline(li, ol[1]); list.append(li); continue
    }
    flushList()
    const p = el('p'); appendInline(p, line); container.append(p)
  }
  flushList()
}

function parseFileBlocks(content) {
  const blocks = []
  const re = /<<<FILE:([^\n>]+)>>>\n([\s\S]*?)<<<END_FILE>>>/g
  let last = 0, m
  const segments = []
  while ((m = re.exec(content)) !== null) {
    const path = m[1].trim()
    if (!path || path.includes('\\') || path.includes(':') ||
        path.split('/').some(part => !part || part === '.' || part === '..')) continue
    if (m.index > last) segments.push({ type: 'text', text: content.slice(last, m.index) })
    const code = m[2].replace(/\n$/, '')
    blocks.push({ path, code })
    segments.push({ type: 'file', path, code })
    last = m.index + m[0].length
  }
  if (last < content.length) segments.push({ type: 'text', text: content.slice(last) })
  return { segments, blocks }
}

function applyFileEdit(path, code) {
  files.set(path, code)
  activeFile = path
  renderFiles()
  setFilesOpen(true)
}

function renderMarkdown(container, content, streaming = false, autoApplyNow = false) {
  container.replaceChildren()
  const { segments } = parseFileBlocks(content)

  for (const seg of segments) {
    if (seg.type === 'file') {
      const existed = files.has(seg.path)
      const card = el('div', '', 'patch-card')
      const head = el('div', '', 'patch-head')
      head.append(el('span', (existed ? 'Update ' : 'Create ') + seg.path, 'patch-title'))
      const acts = el('div', '', 'patch-actions')
      const applyBtn = button(autoApplyNow ? 'Applied' : 'Apply to workspace', e => {
        applyFileEdit(seg.path, seg.code)
        e.currentTarget.textContent = 'Applied'
        e.currentTarget.className = 'patch-btn applied'
      }, 'patch-btn ' + (autoApplyNow ? 'applied' : 'apply'))
      if (autoApplyNow) applyFileEdit(seg.path, seg.code)
      acts.append(copyButton(seg.code, 'patch-btn'), applyBtn)
      head.append(acts)
      const pre = el('pre')
      pre.append(el('code', seg.code))
      card.append(head, pre)
      container.append(card)
      continue
    }

    const parts = seg.text.split('```')
    parts.forEach((piece, i) => {
      if (i % 2 === 1) {
        const nl = piece.indexOf('\n')
        const lang = nl > -1 ? piece.slice(0, nl).trim().slice(0, 24) : ''
        const code = nl > -1 ? piece.slice(nl + 1) : piece
        const wrap = el('div', '', 'code-block')
        const head = el('div', '', 'code-head')
        head.append(el('span', lang || 'code'), copyButton(code, 'code-copy'))
        const pre = el('pre')
        pre.append(el('code', code))
        wrap.append(head, pre)
        container.append(wrap)
      } else if (piece.trim()) {
        renderProse(container, piece)
      }
    })
  }

  if (streaming) {
    const target = container.lastElementChild || container
    target.append(el('span', '', 'stream-cursor'))
  }
}

function bubble(m, streaming = false, autoApplyNow = false) {
  const a = el('article', '', 'msg ' + m.role)
  const head = el('div', '', 'msg-head')
  const author = el('span', m.role === 'user' ? 'You' : m.author, 'msg-author')
  if (m.telemetry) author.append(el('span', m.telemetry, 'telemetry-pill'))
  head.append(author)
  if (!streaming) head.append(copyButton(m.content))
  const body = el('div', '', 'msg-body')
  renderMarkdown(body, m.content, streaming, autoApplyNow)
  a.append(head, body)
  $('log').append(a)
  $('log').scrollTop = $('log').scrollHeight
  return { article: a, body, head, author }
}

function select(t) {
  if (busy) return
  if (current) current.draft = $('ask').value
  current = t
  $('ask').value = t.draft || ''
  $('log').replaceChildren()
  t.messages.forEach(m => bubble(m))
  note('')
  refresh()
  updateRouteChip()
  if (mobile()) setRailOpen(false)
  $('ask').focus()
}

function newThread() {
  if (busy) return
  const t = { title: 'New thread', messages: [] }
  threads.unshift(t)
  select(t)
}

function askConfirm({ title, message, meta = [], warning = '', okLabel = 'Approve & send' }) {
  return new Promise(resolve => {
    const dlg = $('confirm-dialog')
    $('confirm-title').textContent = title
    $('confirm-message').textContent = message
    const dl = $('confirm-meta')
    dl.replaceChildren()
    dl.hidden = meta.length === 0
    for (const [k, v] of meta) dl.append(el('dt', k), el('dd', v))
    const w = $('confirm-warning')
    w.textContent = warning
    w.hidden = !warning
    $('confirm-ok').textContent = okLabel
    const finish = val => {
      dlg.oncancel = null
      $('confirm-ok').onclick = null
      $('confirm-cancel').onclick = null
      $('confirm-close').onclick = null
      if (dlg.open) dlg.close()
      resolve(val)
    }
    $('confirm-ok').onclick = () => finish(true)
    $('confirm-cancel').onclick = () => finish(false)
    $('confirm-close').onclick = () => finish(false)
    dlg.oncancel = e => { e.preventDefault(); finish(false) }
    dlg.showModal()
    $('confirm-ok').focus()
  })
}

$('new').onclick = newThread
$('delete').onclick = async () => {
  if (busy) return
  if (current.messages.length) {
    const ok = await askConfirm({
      title: 'Delete thread',
      message: 'Remove this thread from in-memory history? Export first if you want a Markdown copy.',
      okLabel: 'Delete thread'
    })
    if (!ok) return
  }
  threads = threads.filter(t => t !== current)
  if (threads.length) select(threads[0])
  else newThread()
}

$('export').onclick = () => {
  const a = el('a')
  a.download = 'shellcode-thread.md'
  a.href = URL.createObjectURL(new Blob(
    [current.messages.map(m => '## ' + (m.author || 'You') + '\n\n' + m.content).join('\n\n')],
    { type: 'text/markdown' }
  ))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

document.onkeydown = e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !$('settings').open && !$('confirm-dialog').open && !$('import-dialog').open) {
    e.preventDefault()
    newThread()
  }
}

for (const b of document.querySelectorAll('[data-prompt-id]')) {
  b.onclick = () => {
    $('ask').value = STARTERS[b.dataset.promptId] || ''
    updateRouteChip()
    $('ask').focus()
  }
}

$('attach').onclick = () => $('file').click()
$('file').onchange = async () => {
  const file = $('file').files[0]
  $('file').value = ''
  if (!file) return
  if (file.size > 40000 || /^\.env|\.(pem|pfx|key)$/i.test(file.name)) {
    return note('Select a text file under 40 KB without credentials.')
  }
  const txt = await file.text()
  if (txt.includes('\0')) return note('Choose a plain-text source file.')
  files.set(file.name, txt)
  activeFile = file.name
  renderFiles()
  setFilesOpen(true)
  note('Added ' + file.name + ' to workspace files.', true)
}

// GitHub Public Repo Importer
let importRequest
const importDialog = $('import-dialog')
const importButton = $('import-go')

function openImport() {
  $('gh-import-status').textContent = ''
  importDialog.showModal()
  $('gh-repo-input').focus()
}
$('import-gh').onclick = openImport
$('home-import').onclick = openImport
function cancelImport() {
  importRequest?.abort()
  importRequest = undefined
  importButton.disabled = false
  $('gh-repo-input').disabled = false
}
importDialog.addEventListener('cancel', cancelImport)
for (const id of ['import-cancel', 'import-close']) {
  $(id).onclick = () => {
    cancelImport()
    importDialog.close()
  }
}
importButton.onclick = async () => {
  if (importRequest) return
  const raw = $('gh-repo-input').value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '')
  const out = $('gh-import-status')
  if (!/^[\w.-]+\/[\w.-]+$/.test(raw) || raw.split('/').some(part => part === '.' || part === '..')) {
    out.textContent = 'Enter owner/repo (e.g. Sivadheeraj5356/shellcode).'
    return
  }
  const request = new AbortController()
  importRequest = request
  importButton.disabled = true
  $('gh-repo-input').disabled = true
  const options = { signal: request.signal }
  out.textContent = 'Fetching repository tree…'
  try {
    const r = await fetch('https://api.github.com/repos/' + raw + '/git/trees/HEAD?recursive=1', options)
    if (!r.ok) throw Error('GitHub returned ' + r.status + '. Check that the repository is public.')
    const tree = await r.json()
    const picked = (tree.tree || [])
      .filter(f => f.type === 'blob' && f.size > 0 && f.size < 25000 && /\.(ts|tsx|js|jsx|py|rs|go|md|json|html|css)$/i.test(f.path) && !/(lock|node_modules|dist|build)\//i.test(f.path))
      .slice(0, 10)
    if (!picked.length) throw Error('No small source files found in this repo.')
    const imported = new Map()
    for (const item of picked) {
      const path = item.path.split('/').map(encodeURIComponent).join('/')
      const fr = await fetch('https://raw.githubusercontent.com/' + raw + '/HEAD/' + path, options)
      if (!fr.ok) throw Error('Could not download ' + item.path + ' (HTTP ' + fr.status + ').')
      imported.set(item.path, await fr.text())
    }
    if (request.signal.aborted || !importDialog.open) return
    files.clear()
    for (const [path, content] of imported) files.set(path, content)
    activeFile = [...files.keys()][0] || ''
    renderFiles()
    setFilesOpen(true)
    importDialog.close()
    note('Imported ' + files.size + ' files from ' + raw + ' into workspace.', true)
  } catch (e) {
    if (!request.signal.aborted) out.textContent = e.message + ' Workspace files are unchanged.'
  } finally {
    if (importRequest === request) cancelImport()
  }
}

async function bridge(path, data, signal) {
  const r = await fetch('/bridge/' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal,
    redirect: 'error'
  })
  const j = await r.json()
  if (!r.ok) throw Error(j.error || 'Restart the local workspace.')
  return j
}

function use(p) {
  active = p
  refresh()
  $('settings').close()
  note('')
  $('ask').focus()
}

function field(box, title, value, type = 'text') {
  const l = el('label', title)
  const input = el('input')
  input.type = type
  input.value = value || ''
  input.autocomplete = 'off'
  input.spellcheck = false
  l.append(input)
  box.append(l)
  return input
}

function showModels(p = active.cli ? providers[0] : active) {
  whichTab++
  $('models').className = 'active'
  $('clis').className = ''
  $('list').replaceChildren(...providers.map(q => {
    const b = el('button', '', 'choice-btn' + (p.id === q.id ? ' active' : ''))
    b.type = 'button'
    b.onclick = () => showModels(q)
    const nameWrap = el('span', '', 'choice-btn-name')
    if (profiles.has(q.id)) nameWrap.append(el('span', '', 'saved-dot'))
    nameWrap.append(document.createTextNode(q.name))
    const kind = tierKind(q)
    b.append(nameWrap, el('span', kind.label, 'tier-tag ' + kind.cls))
    return b
  }))

  const box = $('config')
  const saved = profiles.get(p.id)
  box.replaceChildren(el('h2', p.name), el('p', p.label, 'cfg-sub'))

  if (p.id === 'cloud') {
    box.append(
      el('p', cloudOnline
        ? 'Runs live on Cloudflare Workers AI with zero downloads and zero API keys. Tasks route automatically: light -> Llama 3.1 8B, standard -> Qwen 2.5 Coder 32B, heavy -> Llama 3.3 70B.'
        : 'Cloud Workers AI is active on the deployed Cloudflare Worker. On static local previews, select an API key, Ollama, or the offline browser model.', 'cfg-note'),
      (() => {
        const row = el('div', '', 'cfg-actions')
        row.append(button('Use Shellcode Cloud Free', () => use(providers[0]), 'primary-btn'))
        return row
      })()
    )
    return
  }

  if (p.id === 'browser') {
    box.append(
      el('p', 'Optional offline mode: downloads Qwen2.5 Coder 0.5B (~350 MB) from Hugging Face to run on your CPU via WebAssembly.', 'cfg-note'),
      (() => {
        const row = el('div', '', 'cfg-actions')
        row.append(button('Use offline browser model', () => use(p), 'primary-btn'))
        return row
      })()
    )
    return
  }

  const custom = p.id === 'custom'
  const router = p.id === 'router'
  const base = custom ? field(box, 'API base URL including /v1', saved?.base, 'url') : null
  if (base) base.placeholder = 'https://your-endpoint.example/v1'
  if (p.url) {
    const a = el('a', 'Open provider key dashboard', 'cfg-link')
    a.href = p.url; a.target = '_blank'; a.rel = 'noopener noreferrer'
    box.append(a)
  }

  const key = (p.url || custom) ? field(box, custom ? 'API key (optional)' : 'API key (kept in memory only)', saved?.key, 'password') : null
  const relay = el('input')
  relay.type = 'checkbox'
  if (proxyAvailable && p.url && !custom) {
    relay.checked = saved?.proxy === true
    const label = el('label')
    label.append(relay, document.createTextNode(' Send through Shellcode instead of directly to the provider'))
    box.append(label, el('p', 'Optional for browser restrictions. The Shellcode server receives your key and request to forward them to this provider.', 'cfg-note'))
  }
  const model = field(box, 'Model ID', router ? 'openrouter/free' : saved?.model)
  if (base) base.oninput = () => { key.value = ''; model.value = '' }
  model.readOnly = router

  const out = el('output', '', 'cfg-output')
  const options = el('select')
  options.hidden = true
  options.setAttribute('aria-label', 'Available models')
  options.onchange = () => { if (options.value) model.value = options.value }

  function config() {
    if (p.url && !key.value.trim()) throw Error('Paste a provider API key first.')
    return { ...p, proxy: relay.checked, base: endpoint(base ? base.value : p.base), key: key?.value.trim() || '', model: model.value.trim() }
  }

  const actions = el('div', '', 'cfg-actions')
  if (!router) {
    box.append(options)
    actions.append(button('List models', async () => {
      try {
        const cfg = config()
        out.textContent = 'Checking provider…'
        const ids = await api(cfg, null, AbortSignal.timeout(20000), { useProxy: proxyAvailable })
        options.replaceChildren(new Option('Select a discovered model…', ''), ...ids.map(id => new Option(id, id)))
        options.hidden = !ids.length
        out.textContent = ids.length + ' models discovered.'
      } catch (e) {
        out.textContent = e instanceof TypeError ? 'Browser blocked direct listing. Enter a model ID manually or deploy on Workers.' : e.message
      }
    }, 'secondary-btn'))
  }

  actions.append(button('Use provider', () => {
    try {
      const cfg = config()
      if (!cfg.model) throw Error('Choose or enter a model ID.')
      profiles.set(p.id, cfg)
      use(cfg)
    } catch (e) { out.textContent = e.message }
  }, 'primary-btn'))

  if (saved) {
    actions.append(button('Forget key', () => {
      profiles.delete(p.id)
      if (active.id === p.id) active = providers[0]
      refresh()
      showModels(p)
    }, 'secondary-btn'))
  }

  box.append(actions, out, el('p', 'Reloading the page clears keys and in-memory threads. Requests go directly to the provider unless you select the relay. Failed requests are never retried through a different route.', 'cfg-note'))
}

async function showCLIs() {
  const turn = ++whichTab
  $('models').className = ''
  $('clis').className = 'active'
  const box = $('config')
  const list = $('list')
  box.replaceChildren(
    el('h2', 'Local CLI bridge'),
    el('p', 'In the browser, select any harness on the left rail to run online with Cloud Free or BYOK. To execute your actual local CLI binaries (using their local logins), launch the loopback bridge with Bun.', 'cfg-sub')
  )
  list.replaceChildren(...HARNESSES.map(h => el('div', h.name, 'cli-static')))

  if (!local) {
    const cmd = 'git clone https://github.com/Sivadheeraj5356/shellcode.git\ncd shellcode && bun install\nbun run web'
    const wrap = el('div', '', 'code-block')
    const head = el('div', '', 'code-head')
    head.append(el('span', 'sh'), copyButton(cmd, 'code-copy'))
    const pre = el('pre'); pre.append(el('code', cmd))
    wrap.append(head, pre)
    box.append(wrap, el('p', 'Browser tabs cannot spawn local OS executables directly. Opening the printed 127.0.0.1 session link unlocks your local CLIs safely.', 'cfg-note'))
    return
  }

  try {
    const { items } = await bridge('list', {})
    if (turn !== whichTab) return
    function choose(item) {
      list.replaceChildren(...items.map(i => {
        const b = el('button', '', 'choice-btn' + (i.id === item.id ? ' active' : ''))
        b.type = 'button'; b.onclick = () => choose(i)
        const nameWrap = el('span', '', 'choice-btn-name')
        nameWrap.append(el('span', '', 'ready-dot' + (i.ready ? ' is-ready' : '')), document.createTextNode(i.name))
        b.append(nameWrap, el('span', i.ready ? 'READY' : 'ABSENT', 'tier-tag ' + (i.ready ? 'cloud' : 'byok')))
        return b
      }))
      const a = el('a', 'Installation and sign-in docs', 'cfg-link')
      a.href = item.docs; a.target = '_blank'; a.rel = 'noopener noreferrer'
      box.replaceChildren(
        el('h2', item.name),
        el('p', item.ready ? 'Executable detected on PATH.' : 'Install this CLI on PATH and restart `bun run web`.', 'cfg-sub'),
        a,
        el('p', item.auth, 'cfg-note'),
        el('p', 'Runs in a fresh temporary folder (not a sandbox). Vendor permissions and billing apply.', 'cfg-note')
      )
      const actions = el('div', '', 'cfg-actions')
      if (item.ready && item.id === 'opencode') {
        const area = el('div', '', 'model-chips')
        actions.append(button('Discover free models', async () => {
          area.textContent = 'Checking OpenCode zero-priced catalog…'
          try {
            const { models } = await bridge('free', {})
            area.replaceChildren(...models.map(model =>
              button(model, () => use({ ...item, model, cli: true, label: 'OpenCode · zero price verified per run' }), 'model-chip-btn')
            ))
            if (!models.length) area.textContent = 'No zero-priced models verified right now.'
          } catch { area.textContent = 'OpenCode catalog unavailable.' }
        }, 'primary-btn'))
        box.append(actions, area)
      } else { box.append(actions) }
      if (item.ready) actions.append(button('Use ' + item.name + ' binary', () => use({ ...item, cli: true, label: 'Local CLI · vendor billing' }), item.id === 'opencode' ? 'secondary-btn' : 'primary-btn'))
    }
    choose(items.find(i => i.ready) || items[0])
  } catch (e) { box.append(el('p', e.message, 'cfg-output')) }
}

function openSettings(cli = false) {
  if (busy) return
  $('settings').showModal()
  if (cli) showCLIs()
  else showModels()
}

$('settings').onclose = () => { whichTab++; $('config').replaceChildren() }
$('provider').onclick = () => openSettings(active.cli)
$('connect').onclick = () => openSettings(false)
$('local').onclick = () => openSettings(true)
$('home-connect').onclick = () => openSettings(false)
$('home-local').onclick = () => openSettings(true)
$('done').onclick = () => $('settings').close()
$('models').onclick = () => showModels()
$('clis').onclick = showCLIs

function onDevice(messages, signal, onChunk) {
  return new Promise((resolve, reject) => {
    worker ??= new Worker('./engine.js', { type: 'module' })
    const fail = msg => { worker?.terminate(); worker = null; downloaded = false; reject(Error(msg)) }
    signal.onabort = () => fail('Stopped.')
    worker.onerror = () => fail('Cannot start browser inference. Use Cloud Free or an API key.')
    let streamed = ''
    worker.onmessage = ({ data: d }) => {
      if (d.error) return fail(d.error)
      if (d.status) note(d.status, true)
      if (d.chunk) { streamed += d.chunk; onChunk(streamed) }
      if (d.answer !== undefined) { downloaded = true; resolve(d.answer) }
    }
    worker.postMessage(messages)
  })
}

async function cloudChat(messages, signal) {
  const wsFiles = [...files.entries()].map(([path, content]) => ({ path, content }))
  const r = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ messages, harness: activeHarness.id, files: wsFiles })
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Error(j.error || 'Cloud inference returned ' + r.status + '.')
  return j
}

function lock(value) {
  busy = value
  for (const id of ['ask', 'attach', 'new', 'connect', 'local', 'delete', 'provider']) $(id).disabled = value
  const btn = $('send')
  $('send-icon').hidden = value
  $('stop-icon').hidden = !value
  btn.classList.toggle('is-stop', value)
  btn.setAttribute('aria-label', value ? 'Stop generation' : 'Send message')
  refresh()
}

function buildByokMessages(messages) {
  const wsContext = [...files.entries()].map(([p, c]) => `--- ${p} ---\n${c}`).join('\n\n')
  const sys = `You are operating in ${activeHarness.name} harness mode inside Shellcode.\nTo create or modify files in the user's workspace, wrap each updated file in:\n<<<FILE:path>>>\nfull content\n<<<END_FILE>>>\n\nWorkspace files:\n${wsContext}`
  return [{ role: 'system', content: sys }, ...messages]
}

async function send() {
  if (busy) { abort.abort(); return }
  const text = $('ask').value.trim()
  if (!text) return $('ask').focus()
  const p = active

  if (p.id === 'cloud' && !cloudOnline) {
    note('Cloud Free backend is live on the deployed Cloudflare Worker. Pick an API key or offline Qwen here, or open the deployed URL.')
    return openSettings(false)
  }

  if (p.id === 'browser' && !downloaded) {
    const ok = await askConfirm({
      title: 'Download offline browser model',
      message: 'Qwen2.5 Coder 0.5B will download weights (~350 MB) from Hugging Face to run offline in WebAssembly.',
      meta: [['Model', 'Qwen2.5-Coder-0.5B-Instruct (Q4)'], ['Cost', 'Free · offline CPU']],
      okLabel: 'Download & run'
    })
    if (!ok) return openSettings(false)
  }

  const first = current.messages.length === 0
  const messages = [...current.messages.map(({ role, content }) => ({ role, content })), { role: 'user', content: text }]

  if ((p.id === 'cloud' || p.id === 'router') && files.size) {
    const ok = await askConfirm({
      title: 'Share workspace with ' + p.name + '?',
      message: 'This request includes your conversation and workspace files. Remove secrets and sensitive data first.',
      meta: [['Files', String(files.size)], ['Route', p.id === 'cloud' ? 'Cloudflare Workers AI' : p.proxy ? 'Shellcode relay to OpenRouter' : 'OpenRouter']],
      okLabel: 'Send request'
    })
    if (!ok) return
  }
  if (p.cli) {
    const ok = await askConfirm({
      title: 'Run local CLI binary',
      message: 'Send this thread to your installed ' + p.name + ' executable?',
      meta: [['Harness', p.name], ['Model', p.model || 'CLI default'], ['Policy', p.model?.startsWith('opencode/') ? 'OpenCode $0 verified' : 'Vendor account']],
      warning: 'Runs in a fresh temporary folder (not a sandbox). Vendor permissions apply.',
      okLabel: 'Approve & run'
    })
    if (!ok) return
  }

  if (p.base && p.id !== 'router' && p.id !== 'ollama' && p.id !== 'studio') {
    const ok = await askConfirm({
      title: 'Send to external API',
      message: 'Send this thread and workspace context to ' + p.name + '?',
      meta: [['Endpoint', p.base], ['Model', p.model]],
      warning: 'Your provider account may incur usage charges. Shellcode has no automatic paid fallback.',
      okLabel: 'Approve & send'
    })
    if (!ok) return
  }

  abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), p.id === 'browser' ? 600000 : 120000)
  $('ask').value = ''
  updateRouteChip()
  if (first) current.title = text.slice(0, 56)

  const userMsg = messages.at(-1)
  bubble(userMsg)
  const authorLabel = activeHarness.name + ' · ' + p.name
  const live = bubble({ role: 'assistant', content: '', author: authorLabel }, true)
  lock(true)
  note('Routing via ' + activeHarness.name + ' (' + p.name + ')…', true)

  try {
    let answer = ''
    let telemetry = ''

    if (p.id === 'cloud') {
      const res = await cloudChat(messages, abort.signal)
      answer = res.text
      const shortModel = String(res.model || '').split('/').pop()
      telemetry = `${res.tier} · ${shortModel} · ${(res.latencyMs / 1000).toFixed(1)}s · $0`
    } else if (p.cli) {
      answer = (await bridge('run', { id: p.id, model: p.model, messages, approved: true }, abort.signal)).text
      telemetry = 'local CLI'
    } else if (p.id === 'browser') {
      answer = await onDevice(messages, abort.signal, partial => {
        renderMarkdown(live.body, partial, true)
        $('log').scrollTop = $('log').scrollHeight
      })
      telemetry = 'offline wasm · $0'
    } else {
      answer = await api(p, buildByokMessages(messages), abort.signal, { useProxy: proxyAvailable })
      telemetry = p.model || p.name
    }

    if (!answer?.trim()) throw Error('Empty response returned. Try a shorter prompt.')
    const reply = { role: 'assistant', content: answer, author: authorLabel, telemetry }
    if (telemetry) live.author.append(el('span', telemetry, 'telemetry-pill'))
    renderMarkdown(live.body, answer, false, $('auto-apply').checked)
    live.head.append(copyButton(answer))
    current.messages.push(userMsg, reply)
    note('')
  } catch (e) {
    live.article.remove()
    $('log').lastElementChild?.remove()
    if (first) current.title = 'New thread'
    $('ask').value = text
    updateRouteChip()
    note(
      abort.signal.aborted
        ? 'Request stopped.'
        : e instanceof TypeError
          ? 'Connection failed. Check network or switch providers. No silent paid fallback was attempted.'
          : e.message
    )
  } finally {
    clearTimeout(timer)
    lock(false)
    $('ask').focus()
  }
}

$('ask').oninput = updateRouteChip
$('ask').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send()
  }
}
$('send').onclick = send

// Probe Worker /api/status on boot so Cloud Free lights up automatically when deployed
async function detectRuntime() {
  if (local) {
    const badge = $('bridge-badge')
    badge.textContent = 'Local on'
    badge.classList.add('is-local')
  }
  try {
    const r = await fetch('/api/status', { signal: AbortSignal.timeout(4000) })
    if (r.ok) {
      const s = await r.json()
      cloudOnline = Boolean(s.online)
      proxyAvailable = Boolean(s.proxy)
      if (cloudOnline && active.id === 'cloud') {
        active = providers[0]
        refresh()
        return
      }
    }
  } catch { /* static-only host */ }
  // Fallback when served statically without Worker AI
  if (!cloudOnline && active.id === 'cloud') {
    active = providers.find(p => p.id === 'browser') || providers[0]
    refresh()
  }
}

renderHarnesses()
renderFiles()
newThread()
detectRuntime()

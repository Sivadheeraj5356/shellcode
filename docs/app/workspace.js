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

if (local) {
  const badge = $('bridge-badge')
  badge.textContent = 'Bridge on'
  badge.classList.add('is-local')
}

const tools = ['Claude Code', 'Codex', 'Cursor', 'Antigravity', 'Gemini CLI', 'OpenCode', 'Aider', 'Goose']
const STARTERS = {
  write: 'Write a TypeScript function with strict types and minimal dependencies to ',
  debug: 'Find the root cause and propose a minimal fix for this code:\n\n```\n\n```',
  tests: 'Write focused unit tests covering boundary cases for this function:\n\n```\n\n```'
}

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
  if (p.id === 'browser' || p.id === 'ollama' || p.id === 'studio') return { label: 'LOCAL', cls: 'local' }
  if (p.id === 'router') return { label: 'FREE', cls: 'free' }
  return { label: 'BYOK', cls: 'byok' }
}

const profiles = new Map()
let active = providers[0]
let threads = []
let current
let busy = false
let worker
let downloaded = false
let abort
let whichTab = 0

function note(s, info = false) {
  const box = $('notice')
  box.textContent = s
  box.hidden = !s
  box.classList.toggle('is-info', info)
}

const mobile = () => matchMedia('(max-width: 780px)').matches

function setRailOpen(open) {
  $('rail').hidden = !open
  $('scrim').hidden = !(open && mobile())
}

setRailOpen(!mobile())
$('menu').onclick = () => setRailOpen($('rail').hidden)
$('close').onclick = () => setRailOpen(false)
$('scrim').onclick = () => setRailOpen(false)

function updateRouteChip() {
  const chip = $('route-chip')
  const res = scoreTask($('ask').value)
  if (!res) {
    chip.hidden = true
    return
  }
  chip.hidden = false
  chip.textContent = 'route: ' + res.tier
  chip.title = 'Task router score ' + res.score + ' (' + res.reasons.join('; ') + ')'
  chip.className = 'route-chip is-' + res.tier
}

function autoResize() {
  updateRouteChip()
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
    } catch {
      b.textContent = 'Select text'
    }
  }, cls)
}

function appendInline(parent, text) {
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g
  let last = 0
  let m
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
  let list = null
  let listType = ''
  const flushList = () => { if (list) { container.append(list); list = null; listType = '' } }

  for (const raw of lines) {
    const line = raw.trimEnd()
    if (!line.trim()) { flushList(); continue }
    const h = line.match(/^#{1,4}\s+(.+)/)
    if (h) {
      flushList()
      const heading = el('h3')
      appendInline(heading, h[1])
      container.append(heading)
      continue
    }
    const ul = line.match(/^\s*[-*]\s+(.+)/)
    if (ul) {
      if (listType !== 'ul') { flushList(); list = el('ul'); listType = 'ul' }
      const li = el('li')
      appendInline(li, ul[1])
      list.append(li)
      continue
    }
    const ol = line.match(/^\s*\d+\.\s+(.+)/)
    if (ol) {
      if (listType !== 'ol') { flushList(); list = el('ol'); listType = 'ol' }
      const li = el('li')
      appendInline(li, ol[1])
      list.append(li)
      continue
    }
    flushList()
    const p = el('p')
    appendInline(p, line)
    container.append(p)
  }
  flushList()
}

function renderMarkdown(container, content, streaming = false) {
  container.replaceChildren()
  const parts = content.split('```')
  parts.forEach((segment, i) => {
    if (i % 2 === 1) {
      const nl = segment.indexOf('\n')
      const lang = nl > -1 ? segment.slice(0, nl).trim().slice(0, 24) : ''
      const code = nl > -1 ? segment.slice(nl + 1) : segment
      const wrap = el('div', '', 'code-block')
      const head = el('div', '', 'code-head')
      head.append(el('span', lang || 'code'), copyButton(code, 'code-copy'))
      const pre = el('pre')
      pre.append(el('code', code))
      wrap.append(head, pre)
      container.append(wrap)
    } else if (segment.trim()) {
      renderProse(container, segment)
    }
  })
  if (streaming) {
    const target = container.lastElementChild || container
    target.append(el('span', '', 'stream-cursor'))
  }
}

function bubble(m, streaming = false) {
  const a = el('article', '', 'msg ' + m.role)
  const head = el('div', '', 'msg-head')
  const author = el('span', m.role === 'user' ? 'You' : m.author, 'msg-author')
  head.append(author)
  if (!streaming) head.append(copyButton(m.content))
  const body = el('div', '', 'msg-body')
  renderMarkdown(body, m.content, streaming)
  a.append(head, body)
  $('log').append(a)
  $('log').scrollTop = $('log').scrollHeight
  return { article: a, body, head }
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
  autoResize()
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
    for (const [k, v] of meta) {
      dl.append(el('dt', k), el('dd', v))
    }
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
      message: 'Remove this thread from in-memory history? Export it first if you want a Markdown copy.',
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
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !$('settings').open && !$('confirm-dialog').open) {
    e.preventDefault()
    newThread()
  }
}

for (const b of document.querySelectorAll('[data-prompt-id]')) {
  b.onclick = () => {
    $('ask').value = STARTERS[b.dataset.promptId] || ''
    autoResize()
    $('ask').focus()
  }
}

$('attach').onclick = () => $('file').click()
$('file').onchange = async () => {
  const file = $('file').files[0]
  $('file').value = ''
  if (!file) return
  if (file.size > 30000 || /^\.env|\.(pem|pfx|key)$/i.test(file.name)) {
    return note('Select a text file under 30 KB without credentials.')
  }
  const txt = await file.text()
  const ext = (file.name.split('.').pop() || '').replace(/[^\w+-]/g, '')
  const prefix = $('ask').value ? $('ask').value + '\n\n' : ''
  const body = prefix + file.name + '\n```' + ext + '\n' + txt + '\n```'
  if (txt.includes('\0') || body.length > 32000) return note('Choose a smaller plain-text file.')
  $('ask').value = body
  autoResize()
  note('Attached ' + file.name + '. Review pasted contents for secrets before sending.', true)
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

  if (p.id === 'browser') {
    box.append(
      el('p', 'Qwen2.5 Coder 0.5B runs locally on your CPU via WebAssembly. First use downloads weights from Hugging Face (~350 MB). Best for short edits and snippets with zero API key.', 'cfg-note'),
      (() => {
        const row = el('div', '', 'cfg-actions')
        row.append(button('Use browser model', () => use(providers[0]), 'primary-btn'))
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
    a.href = p.url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    box.append(a)
  }

  const key = (p.url || custom) ? field(box, custom ? 'API key (optional)' : 'API key (kept in memory only)', saved?.key, 'password') : null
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
    return { ...p, base: endpoint(base ? base.value : p.base), key: key?.value.trim() || '', model: model.value.trim() }
  }

  const actions = el('div', '', 'cfg-actions')
  if (!router) {
    box.append(options)
    actions.append(button('List models', async () => {
      try {
        const cfg = config()
        if (custom && cfg.key) {
          const ok = await askConfirm({
            title: 'Send key to custom endpoint',
            message: 'Shellcode will query /models on this endpoint using your supplied key.',
            meta: [['Endpoint', cfg.base]],
            okLabel: 'List models'
          })
          if (!ok) return
        }
        out.textContent = 'Checking provider…'
        const ids = await api(cfg, null, AbortSignal.timeout(20000))
        options.replaceChildren(new Option('Select a discovered model…', ''), ...ids.map(id => new Option(id, id)))
        options.hidden = !ids.length
        out.textContent = ids.length + ' models discovered.'
      } catch (e) {
        out.textContent = e instanceof TypeError
          ? 'Browser blocked direct listing (CORS or network). Enter a model ID manually or use the CLI.'
          : e.message
      }
    }, 'secondary-btn'))
  }

  actions.append(button('Use provider', () => {
    try {
      const cfg = config()
      if (!cfg.model) throw Error('Choose or enter a model ID.')
      profiles.set(p.id, cfg)
      use(cfg)
    } catch (e) {
      out.textContent = e.message
    }
  }, 'primary-btn'))

  if (saved) {
    actions.append(button('Forget key', () => {
      profiles.delete(p.id)
      if (active.id === p.id) active = providers[0]
      refresh()
      showModels(p)
    }, 'secondary-btn'))
  }

  box.append(actions, out, el('p', 'Requests go directly from your browser to this endpoint. Reloading the page clears keys and in-memory threads.', 'cfg-note'))
}

async function showCLIs() {
  const turn = ++whichTab
  $('models').className = ''
  $('clis').className = 'active'
  const box = $('config')
  const list = $('list')
  box.replaceChildren(
    el('h2', 'Local CLI bridge'),
    el('p', 'Launch the local server with Bun and open the private loopback URL printed in your terminal. Installed CLIs keep their own sign-in.', 'cfg-sub')
  )
  list.replaceChildren(...tools.map(name => el('div', name, 'cli-static')))

  if (!local) {
    const cmd = 'git clone https://github.com/Sivadheeraj5356/shellcode.git\ncd shellcode\nbun run web'
    const wrap = el('div', '', 'code-block')
    const head = el('div', '', 'code-head')
    head.append(el('span', 'sh'), copyButton(cmd, 'code-copy'))
    const pre = el('pre')
    pre.append(el('code', cmd))
    wrap.append(head, pre)
    box.append(wrap, el('p', 'Keep the printed loopback session link private. The hosted website cannot inspect or spawn local executables.', 'cfg-note'))
    return
  }

  try {
    const { items } = await bridge('list', {})
    if (turn !== whichTab) return
    function choose(item) {
      list.replaceChildren(...items.map(i => {
        const b = el('button', '', 'choice-btn' + (i.id === item.id ? ' active' : ''))
        b.type = 'button'
        b.onclick = () => choose(i)
        const nameWrap = el('span', '', 'choice-btn-name')
        nameWrap.append(el('span', '', 'ready-dot' + (i.ready ? ' is-ready' : '')), document.createTextNode(i.name))
        b.append(nameWrap, el('span', i.ready ? 'READY' : 'ABSENT', 'tier-tag ' + (i.ready ? 'local' : 'byok')))
        return b
      }))

      const a = el('a', 'Installation and sign-in docs', 'cfg-link')
      a.href = item.docs
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      box.replaceChildren(
        el('h2', item.name),
        el('p', item.ready ? 'Executable detected on PATH. Sign-in is verified by the CLI on run.' : 'Install this CLI on PATH and restart `bun run web`.', 'cfg-sub'),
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
          } catch {
            area.textContent = 'OpenCode catalog unavailable.'
          }
        }, 'primary-btn'))
        box.append(actions, area)
      } else {
        box.append(actions)
      }
      if (item.ready) {
        actions.append(button('Use ' + item.name, () => use({ ...item, cli: true, label: 'Local CLI · vendor billing' }), item.id === 'opencode' ? 'secondary-btn' : 'primary-btn'))
      }
    }
    choose(items.find(i => i.ready) || items[0])
  } catch (e) {
    box.append(el('p', e.message, 'cfg-output'))
  }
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
    worker.onerror = () => fail('Cannot start browser inference. Switch to a local server or API key.')
    let streamed = ''
    worker.onmessage = ({ data: d }) => {
      if (d.error) return fail(d.error)
      if (d.status) note(d.status, true)
      if (d.chunk) {
        streamed += d.chunk
        onChunk(streamed)
      }
      if (d.answer !== undefined) {
        downloaded = true
        resolve(d.answer)
      }
    }
    worker.postMessage(messages)
  })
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

async function send() {
  if (busy) { abort.abort(); return }
  const text = $('ask').value.trim()
  if (!text) return $('ask').focus()
  const p = active

  if (p.id === 'browser' && !downloaded) {
    const ok = await askConfirm({
      title: 'Download on-device model',
      message: 'Qwen2.5 Coder 0.5B will download weights (~350 MB) from Hugging Face and run on your CPU in WebAssembly.',
      meta: [['Model', 'Qwen2.5-Coder-0.5B-Instruct (Q4)'], ['Cost', 'Free · local browser CPU']],
      okLabel: 'Download & run'
    })
    if (!ok) return openSettings(false)
  }

  const first = current.messages.length === 0
  const messages = [...current.messages.map(({ role, content }) => ({ role, content })), { role: 'user', content: text }]
  const contextSize = messages.reduce((n, m) => n + m.content.length, 0)
  if (contextSize > (p.id === 'browser' ? 6000 : p.cli ? 12000 : 32000)) {
    return note('Context is too long for this target. Start a new thread or shorten the prompt.')
  }

  if (p.cli) {
    const ok = await askConfirm({
      title: 'Run local CLI',
      message: 'Send this thread to your installed ' + p.name + ' CLI?',
      meta: [
        ['Harness', p.name],
        ['Model', p.model || 'CLI default'],
        ['Cost policy', p.model?.startsWith('opencode/') ? 'OpenCode zero-price verified' : 'Vendor account / billing']
      ],
      warning: 'Runs in a fresh temporary folder (not a sandbox). The CLI uses its own local permissions.',
      okLabel: 'Approve & run'
    })
    if (!ok) return
  }

  if (p.base) {
    const ok = await askConfirm({
      title: 'Send to external endpoint',
      message: 'Send the current thread directly from your browser to ' + p.name + '?',
      meta: [
        ['Endpoint', p.base],
        ['Model', p.model],
        ['Policy', p.id === 'router' ? 'Fixed openrouter/free route only' : p.label]
      ],
      warning: p.id === 'router' || p.id === 'ollama' || p.id === 'studio' ? '' : 'Your provider account may incur usage charges. Shellcode has no automatic paid fallback.',
      okLabel: 'Approve & send'
    })
    if (!ok) return
  }

  abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), p.id === 'browser' ? 600000 : 120000)
  $('ask').value = ''
  autoResize()
  if (first) current.title = text.slice(0, 56)

  const userMsg = messages.at(-1)
  bubble(userMsg)
  const authorLabel = p.name + (p.model ? ' · ' + p.model : '')
  const live = bubble({ role: 'assistant', content: '', author: authorLabel }, true)
  lock(true)
  note('Waiting for ' + p.name + '…', true)

  try {
    const answer = p.cli
      ? (await bridge('run', { id: p.id, model: p.model, messages, approved: true }, abort.signal)).text
      : p.id === 'browser'
        ? await onDevice(messages, abort.signal, partial => {
            renderMarkdown(live.body, partial, true)
            $('log').scrollTop = $('log').scrollHeight
          })
        : await api(p, messages, abort.signal)

    if (!answer?.trim()) throw Error('Empty response returned. Try a shorter prompt.')
    const reply = { role: 'assistant', content: answer, author: authorLabel }
    renderMarkdown(live.body, answer, false)
    live.head.append(copyButton(answer))
    current.messages.push(userMsg, reply)
    note('')
  } catch (e) {
    live.article.remove()
    $('log').lastElementChild?.remove()
    if (first) current.title = 'New thread'
    $('ask').value = text
    autoResize()
    note(
      abort.signal.aborted
        ? 'Request stopped.'
        : e instanceof TypeError
          ? 'Connection failed. Check endpoint reachability and browser CORS settings. No fallback was attempted.'
          : e.message
    )
  } finally {
    clearTimeout(timer)
    lock(false)
    $('ask').focus()
  }
}

$('ask').oninput = autoResize
$('ask').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send()
  }
}
$('send').onclick = send

newThread()

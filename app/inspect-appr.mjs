import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electron from 'electron'
delete process.env.ELECTRON_RUN_AS_NODE
delete process.env.ELECTRON_RENDERER_URL
const temp = mkdtempSync(join(tmpdir(), 'pp-reload-'))
const project = join(temp, 'project')
mkdirSync(project, { recursive: true })
const fakeCli = join(process.cwd(), 'scripts', 'fake-claude-cli.mjs')
const child = spawn(electron, ['--inspect=9229', '--remote-debugging-port=9339', '.'], { env: { ...process.env, AGENT_WORKSPACE_SMOKE: '1', AGENT_WORKSPACE_SMOKE_USER_DATA: join(temp, 'ud') } })
child.stdout.on('data', () => {}); child.stderr.on('data', () => {})
setTimeout(() => { console.error('watchdog'); child.kill(); process.exit(2) }, 900000)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function connect(port, pick) {
  for (let i = 0; i < 400; i++) {
    try { const t = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find(pick); if (t) { const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r)); return ws } } catch {}
    await sleep(50)
  }
  throw new Error('no target ' + port)
}
let id = 0
const send = (ws, method, params) => new Promise((resolve) => {
  const my = ++id
  ws.addEventListener('message', function h(m) { const d = JSON.parse(m.data); if (d.id === my) { ws.removeEventListener('message', h); resolve(d.result) } })
  ws.send(JSON.stringify({ id: my, method, params }))
})
const call = (ws, expression) => send(ws, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }).then((r) => r?.result?.value ?? r)
const main = await connect(9229, () => true)
await call(main, `(() => { const { app } = process.mainModule.require('electron'); app.quit = () => {}; app.exit = () => {}; return 1 })()`)
const page = await connect(9339, (t) => t.type === 'page')
await sleep(4000)
const runners = await call(page, `window.api.detectRunners()`)
const gem = runners.find((r) => r.provider === 'gemini-cli')
console.log('runners', JSON.stringify(runners.map((r) => [r.id, r.version, r.available])))
if (!gem) { console.log('NO GEMINI'); child.kill(); process.exit(0) }
const status = (sid) => call(page, `window.api.listEvents(${JSON.stringify(sid)}).then(ev => { const s = ev.filter(e => e.event.t === 'status').map(e => e.event); const msgs = ev.filter(e => e.event.t === 'message' && e.event.role === 'assistant').map(e => e.event.text); const meta = ev.find(e => e.event.t === 'session-meta'); return { last: s.at(-1), msgs, cli: meta && meta.event.meta.cliSessionId } })`)
const waitDone = async (sid, turn) => { for (let i = 0; i < 170; i++) { const r = await status(sid); const st = r.last && r.last.status; if (st && ['failed','auth-required','stopped'].includes(st)) return r; if (st === 'completed' && r.msgs.length >= turn) return r; await sleep(1000) } return status(sid) }
await call(page, `(() => { window.__appr = []; window.api.onApprovalRequest((r) => window.__appr.push(r)); return 1 })()`)
const fs = await import('node:fs')
async function trial(file, decision, extra) {
  const prompt = `${file} 파일을 만들고 내용으로 ok 를 써.${extra}`
  const sid = await call(page, `window.api.startSession({ cwd: ${JSON.stringify(project)}, isolate: false, model: 'gemini-3.5-flash-lite', prompt: ${JSON.stringify(prompt)}, runner: ${JSON.stringify(gem)} })`)
  let req
  for (let k = 0; k < 120 && !req; k++) { await sleep(1000); req = await call(page, `window.api.listOpenApprovals().then(list => list.find(r => r.sessionId === ${JSON.stringify(sid)}) || false)`); if (!req || req.result) req = undefined }
  if (!req) { const ev = await call(page, `window.api.listEvents(${JSON.stringify(sid)}).then(ev => ev.map(e => e.event.t + ':' + (e.event.status || e.event.name || '')).join(' '))`); return { file, error: 'no approval request', ev } }
  await call(page, `window.api.resolveApproval(${JSON.stringify(req.id)}, ${JSON.stringify(decision)})`)
  let last
  for (let k = 0; k < 120; k++) { await sleep(1000); last = await call(page, `window.api.listEvents(${JSON.stringify(sid)}).then(ev => ({ st: ev.filter(e => e.event.t === 'status').map(e => e.event.status).at(-1), msg: ev.filter(e => e.event.t === 'message' && e.event.role === 'assistant').map(e => e.event.text).at(-1) }))`); if (['completed','failed'].includes(last.st)) break }
  return { file, decision, card: { tool: req.tool, input: req.input, risk: req.risk }, status: last.st, answer: last.msg, exists: fs.existsSync(join(project, file)) }
}
console.log('allow', JSON.stringify(await trial('allow.txt', 'allow', '')))
console.log('deny', JSON.stringify(await trial('deny.txt', 'deny', ' 거부되면 다시 시도하지 말고 거부 이유를 그대로 말해.')))
child.kill()
process.exit(0)

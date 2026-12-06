// Thilos Fork: Spiegel des laufenden Trainings auf dem Server (thilo/docs/2026-12-06-live-session.md).
//
// `S.active` geht nicht mit dem Sync des Stands auf den Server (pushState lässt es weg) und bleibt auf
// dem Gerät führend. Dieser Spiegel schickt es zusätzlich über eine eigene Route: jede Änderung
// ~1 s gebündelt als PUT /api/live, und solange ein Training läuft und die App sichtbar ist, alle 5 s
// ein Abgleich (PUT, wenn sich seit dem letzten Spiegel etwas geändert hat, sonst GET), sofort auch
// beim Zurückkommen in die App. Jede Antwort bringt die offenen Live-Aufträge von Coach und Claude
// mit; der Store wendet sie an (takeLiveOps), und der nächste Spiegel bestätigt sie über
// `active.liveDone`. Ohne Server (Gast, Lokal, nicht gekoppelt) und bei Netzfehlern still.

const DEBOUNCE_MS = 1000
const TICK_MS = 5000
// Ein Gerät, das selbst kein Training gespiegelt hat, meldet auch kein Ende: ein offener Browser-Tab
// ohne Training würde sonst das laufende Training des iPhones vom Server nehmen.
const NOTHING = JSON.stringify({ active: null })

/** Die Pause für den Spiegel: `{end?, forIdx?}` oder undefined, wenn keine läuft. */
export function timerOf(tm) {
  if (!tm || typeof tm !== 'object') return undefined
  const out = {}
  if (Number(tm.endsAt) > 0 && !tm.paused && !tm.ready) out.end = Number(tm.endsAt)
  if (Number.isInteger(tm.forIdx)) out.forIdx = tm.forIdx
  return Object.keys(out).length ? out : undefined
}

/**
 * `store`: der App-Store (getState, subscribe; `user`, `ready`, `S.active`, `takeLiveOps`).
 * `ui`: der UI-Store (getState().timer, subscribe), optional. `api(path, opts)` wie lib/api.js.
 * `onActive(cb)`: die App kommt in den Vordergrund (lib/mobile.js onAppActive).
 */
export function createLiveMirror({ store, ui = null, api, onActive = () => {}, doc = globalThis.document, win = globalThis.window, timers = globalThis } = {}) {
  let lastSent = NOTHING   // der zuletzt angekommene Spiegel, als JSON
  let busy = false
  let again = null         // ein Abgleich, der während eines laufenden gewünscht wurde
  let debTm = null
  let tickTm = null
  let stopped = false

  const st = () => store.getState()
  const signedIn = () => !!st().user && !!st().ready
  const visible = () => !doc || doc.visibilityState !== 'hidden'
  const running = () => !stopped && signedIn() && !!st().S?.active && visible()
  const timerNow = () => timerOf(ui?.getState?.()?.timer)

  const body = () => {
    const active = st().S?.active || null
    if (!active) return NOTHING
    const timer = timerNow()
    return JSON.stringify(timer ? { active, timer } : { active })
  }

  /** Ein Abgleich: PUT, wenn der Spiegel veraltet ist; sonst GET, wenn `fetch` und ein Training läuft. */
  async function sync({ fetch = false } = {}) {
    if (stopped || !signedIn()) return
    if (busy) { again = { fetch: fetch || !!again?.fetch }; return }
    const str = body()
    const put = str !== lastSent
    if (!put && !(fetch && str !== NOTHING)) return
    busy = true
    try {
      const res = put ? await api('/api/live', { method: 'PUT', body: str }) : await api('/api/live')
      if (put) lastSent = str
      const ops = Array.isArray(res?.ops) ? res.ops : []
      if (ops.length && st().S?.active && typeof st().takeLiveOps === 'function') st().takeLiveOps(ops)
    } catch {
      // Offline, kein Server, abgemeldet (not-paired, 401): still; der nächste Anlass versucht es wieder.
    } finally {
      busy = false
    }
    if (again && !stopped) { const next = again; again = null; await sync(next) }
  }

  const soon = () => {
    if (debTm || stopped) return
    debTm = timers.setTimeout(() => { debTm = null; sync() }, DEBOUNCE_MS)
  }
  const loop = () => {
    if (tickTm || !running()) return
    tickTm = timers.setTimeout(async () => {
      tickTm = null
      if (!running()) return
      await sync({ fetch: true })
      loop()
    }, TICK_MS)
  }
  const now = () => { sync({ fetch: true }); loop() }

  const unsubs = []
  unsubs.push(store.subscribe((s, p) => {
    if (s.S?.active === p?.S?.active && s.user === p?.user && s.ready === p?.ready) return
    soon()
    loop()
  }))
  let lastTimer = JSON.stringify(timerNow() ?? null)
  if (ui?.subscribe) unsubs.push(ui.subscribe(() => {
    const t = JSON.stringify(timerNow() ?? null)
    if (t === lastTimer) return
    lastTimer = t
    if (st().S?.active) soon()
  }))
  const onVisible = () => { if (visible()) now() }
  doc?.addEventListener?.('visibilitychange', onVisible)
  win?.addEventListener?.('online', now)
  onActive(now)
  loop()

  return {
    sync,
    stop() {
      stopped = true
      timers.clearTimeout(debTm); timers.clearTimeout(tickTm)
      debTm = tickTm = null
      unsubs.forEach(u => u())
      doc?.removeEventListener?.('visibilitychange', onVisible)
      win?.removeEventListener?.('online', now)
    },
  }
}

let started = null
/** Startet den Spiegel einmal für die App (main.jsx). */
export function startLiveMirror(store, ui) {
  if (!started) {
    started = Promise.all([import('./api.js'), import('./mobile.js')])
      .then(([{ api }, { onAppActive }]) => createLiveMirror({ store, ui, api, onActive: onAppActive }))
  }
  return started
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { create } from 'zustand'
import { createLiveMirror, timerOf } from './live-mirror.js'
import { applyLiveOps } from './live-ops.js'

const T = 1_800_000_000_000
const running = () => ({ id: 'a1', start: T - 1000, cur: 0, entries: [{ id: '0025', target: { sets: 1, reps: 5 }, sets: [{ w: 50, r: 5, done: false }] }] })

// Ein Store wie useStore, so weit der Spiegel ihn braucht; takeLiveOps wendet an wie der echte.
const makeStore = (active = null, user = { id: 'u' }) => create((set, get) => ({
  S: { active }, user, ready: true,
  update(mut) { const S = JSON.parse(JSON.stringify(get().S)); mut(S); set({ S }) },
  takeLiveOps(ops) {
    const r = applyLiveOps(get().S.active, ops, { buildNew: id => ({ id, target: {}, sets: [] }), now: () => T })
    if (r.applied.length) get().update(S => { S.active = r.active })
    return r
  },
}))
const makeUI = () => create(() => ({ timer: null }))
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }

let calls, queue, api, doc, mirror
const fakeDoc = () => {
  const l = {}
  return { visibilityState: 'visible', addEventListener: (k, f) => { l[k] = f }, removeEventListener: () => {}, fire: k => l[k]?.() }
}
beforeEach(() => {
  vi.useFakeTimers()
  calls = []
  queue = []   // ops, die der Server bei der nächsten Antwort mitgibt
  api = vi.fn(async (path, o = {}) => {
    const method = o.method || 'GET'
    const body = o.body ? JSON.parse(o.body) : null
    calls.push({ path, method, body })
    const done = new Set(body?.active?.liveDone || [])
    if (method === 'PUT' && body.active === null) queue = []
    queue = queue.filter(x => !done.has(x.oid))
    return method === 'PUT' ? { ok: true, ops: queue } : { ops: queue, at: T }
  })
  doc = fakeDoc()
})
afterEach(() => { mirror?.stop(); mirror = null; vi.useRealTimers() })
const start = (store, ui = makeUI(), extra = {}) => { mirror = createLiveMirror({ store, ui, api, doc, win: null, timers: globalThis, ...extra }); return mirror }

describe('timerOf', () => {
  it('Pausenende und forIdx; pausiert oder fertig ohne Ende; nichts → undefined', () => {
    expect(timerOf(null)).toBeUndefined()
    expect(timerOf({ endsAt: T, forIdx: 2, left: 30 })).toEqual({ end: T, forIdx: 2 })
    expect(timerOf({ endsAt: T, forIdx: 1, paused: true })).toEqual({ forIdx: 1 })
    expect(timerOf({ endsAt: T, ready: true })).toBeUndefined()
  })
})

describe('Live-Spiegel', () => {
  it('Änderung am Training: nach ~1 s gebündelt ein PUT mit active (und timer)', async () => {
    const store = makeStore(null)
    const ui = makeUI()
    start(store, ui)
    store.getState().update(S => { S.active = running() })
    store.getState().update(S => { S.active.cur = 0; S.active.note = 'x' })
    ui.setState({ timer: { endsAt: T + 60_000, forIdx: 0, left: 60 } })
    await vi.advanceTimersByTimeAsync(900)
    expect(calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(200)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ path: '/api/live', method: 'PUT' })
    expect(calls[0].body.active.note).toBe('x')
    expect(calls[0].body.timer).toEqual({ end: T + 60_000, forIdx: 0 })
  })

  it('alle 5 s abgleichen: GET ohne Änderung, PUT nach einer Änderung', async () => {
    const store = makeStore(running())
    start(store)
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls.map(c => c.method)).toEqual(['PUT'])   // erster Spiegel
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls.map(c => c.method)).toEqual(['PUT', 'GET'])
    store.getState().update(S => { S.active.entries[0].sets[0].done = true })
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls.map(c => c.method)).toEqual(['PUT', 'GET', 'PUT'])
    await vi.advanceTimersByTimeAsync(4000)
    expect(calls.at(-1).method).toBe('GET')
  })

  it('unsichtbar: kein Abgleich; sichtbar: sofort', async () => {
    const store = makeStore(running())
    start(store)
    await vi.advanceTimersByTimeAsync(5000)
    doc.visibilityState = 'hidden'
    await vi.advanceTimersByTimeAsync(20_000)
    const n = calls.length
    doc.visibilityState = 'visible'
    doc.fire('visibilitychange')
    await flush()
    expect(calls.length).toBe(n + 1)
    expect(calls.at(-1).method).toBe('GET')
  })

  it('Aufträge in der Antwort: angewendet, dann bestätigt; keine Schleife', async () => {
    const store = makeStore(running())
    start(store)
    queue = [{ oid: 'o1', ts: T, by: 'Coach', op: 'note', text: 'Knie' }]
    await vi.advanceTimersByTimeAsync(5000)
    expect(store.getState().S.active.note).toBe('Knie')
    expect(store.getState().S.active.liveDone).toEqual(['o1'])
    await vi.advanceTimersByTimeAsync(1000)
    const put = calls.at(-1)
    expect(put.method).toBe('PUT')
    expect(put.body.active.liveDone).toEqual(['o1'])
    expect(queue).toEqual([])
    const n = calls.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls.slice(n).map(c => c.method)).toEqual(['GET', 'GET'])
  })

  it('Training beendet: einmal PUT {active: null}; ein Gerät ohne Training meldet nichts', async () => {
    const store = makeStore(running())
    start(store)
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(5000)
    store.getState().update(S => { S.active = null })
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', body: { active: null } })
    const n = calls.length
    await vi.advanceTimersByTimeAsync(20_000)
    store.getState().update(S => { S.x = 1 })
    await vi.advanceTimersByTimeAsync(2000)
    expect(calls.length).toBe(n)

    mirror.stop()
    calls = []
    const idle = makeStore(null)
    start(idle)
    idle.getState().update(S => { S.x = 2 })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(calls).toEqual([])
  })

  it('nicht angemeldet: nichts; Fehler (offline, not-paired): still, nächster Tick versucht es wieder', async () => {
    const guest = makeStore(running(), null)
    start(guest)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(calls).toEqual([])
    mirror.stop()

    const store = makeStore(running())
    let fail = true
    const real = api
    api = vi.fn(async (p, o) => { if (fail) { calls.push({ failed: true }); throw Object.assign(new Error('x'), { code: 'not-paired' }) } return real(p, o) })
    start(store)
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toEqual([{ failed: true }])
    fail = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls.at(-1).method).toBe('PUT')   // der Spiegel ist noch nicht angekommen
  })

  it('ein PUT zur Zeit: was währenddessen kommt, geht danach', async () => {
    const store = makeStore(running())
    let release
    const real = api
    api = vi.fn((p, o) => (calls.length === 0 ? new Promise(r => { release = () => r(real(p, o)) }) : real(p, o)))
    start(store)
    store.getState().update(S => { S.active.note = 'a' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(api).toHaveBeenCalledTimes(1)
    store.getState().update(S => { S.active.note = 'b' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(api).toHaveBeenCalledTimes(1)
    release()
    await flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(api).toHaveBeenCalledTimes(2)
    expect(calls.at(-1).body.active.note).toBe('b')
  })
})

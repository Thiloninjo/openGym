// @vitest-environment happy-dom

/* Thilos Fork: Live-Aufträge (lib/live-ops.js) im Store, wie lib/live-mirror.js sie aus der Antwort von
   /api/live übergibt: angewendet wie eine lokale Änderung, gespeichert, Hinweis als Toast, die Pause
   an einer Übung (timer.forIdx) rückt mit. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ui = vi.hoisted(() => ({ toast: vi.fn(), stopRest: vi.fn(), stopWork: vi.fn(), timer: null, work: null }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(async () => ({})), setRemoteAuth: vi.fn() }))
vi.mock('./useUI.js', () => ({ useUI: { getState: () => ui, setState: p => Object.assign(ui, p) } }))

import { DEF, useStore } from './useStore.js'

const clone = v => JSON.parse(JSON.stringify(v))
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms))
const T = Date.now()
const entry = (id, done = []) => ({ id, target: { mode: 'reps', sets: 3, reps: 12, weight: 10 },
  sets: [0, 1, 2].map(i => ({ w: 10, r: 12, done: done.includes(i) })) })
const running = () => ({ id: 'a1', d: '2026-12-06', start: T - 3_600_000, cur: 1, entries: [entry('0025', [0]), entry('0334'), entry('0027')] })
const S = () => useStore.getState().S

beforeEach(() => {
  localStorage.clear()
  ui.toast.mockReset(); ui.stopRest.mockReset(); ui.stopWork.mockReset(); ui.timer = null; ui.work = null
  useStore.setState({ S: { ...clone(DEF), active: running() }, user: null, ready: true })
})

describe('takeLiveOps', () => {
  it('fügt hinzu wie die App, speichert, Toast mit Hinweis; Pause dahinter rückt mit', async () => {
    ui.timer = { left: 60, total: 90, forIdx: 2 }
    const r = useStore.getState().takeLiveOps([{ oid: 'o1', ts: T, by: 'Claude', op: 'add', exId: '0739', cfg: { sets: 2, reps: 10, weight: 80 } }])
    await tick()
    expect(r.applied).toEqual(['o1'])
    expect(S().active.entries.map(e => e.id)).toEqual(['0025', '0334', '0739', '0027'])
    const added = S().active.entries[2]
    expect(added.target).toMatchObject({ sets: 2, reps: 10, weight: 80 })
    expect(added.sets.map(s => s.w)).toEqual([80, 80])
    expect(S().active.cur).toBe(1)
    expect(S().active.liveDone).toEqual(['o1'])
    expect(JSON.parse(localStorage.getItem('gym_state_v1')).active.liveDone).toEqual(['o1'])
    expect(ui.toast).toHaveBeenCalledTimes(1)
    expect(ui.toast.mock.calls[0][0]).toMatch(/^Claude: .+ hinzugefügt$/)
    expect(ui.toast.mock.calls[0][1]).toEqual({ ms: 6000 })
    expect(ui.timer.forIdx).toBe(3)
  })

  it('schon bestätigt: nichts, kein Toast', async () => {
    useStore.setState({ S: { ...S(), active: { ...running(), liveDone: ['o1'] } } })
    const before = S()
    expect(useStore.getState().takeLiveOps([{ oid: 'o1', ts: T, by: 'Coach', op: 'note', text: 'x' }])).toBe(null)
    await tick()
    expect(S()).toBe(before)
    expect(ui.toast).not.toHaveBeenCalled()
  })

  it('die Übung der Pause entfernt: Pause aus; ein Halte-Timer hört auf', async () => {
    ui.timer = { left: 60, total: 90, forIdx: 1 }
    ui.work = { idx: 2 }
    useStore.getState().takeLiveOps([{ oid: 'o2', ts: T, by: 'Coach', op: 'remove', exId: '0334' }])
    await tick()
    expect(S().active.entries.map(e => e.id)).toEqual(['0025', '0027'])
    expect(ui.stopRest).toHaveBeenCalled()
    expect(ui.stopWork).toHaveBeenCalled()
  })

  it('ohne laufendes Training: nichts', () => {
    useStore.setState({ S: { ...S(), active: null } })
    expect(useStore.getState().takeLiveOps([{ oid: 'o3', ts: T, by: 'Coach', op: 'note', text: 'x' }])).toBe(null)
  })
})

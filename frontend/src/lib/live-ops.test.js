import { describe, expect, it } from 'vitest'
import { applyLiveOps, liveConfig, movedAny, targetText, LIVE_DONE_MAX } from './live-ops.js'
import { buildAddedEntry, addSeedConfig } from './active-exercise-add.js'
import { liveConfig as cfgOf, liveAddConfig } from './live-ops.js'

// 0334 Seitheben (KH), 0584 Seitheben (Maschine), 0025 Bankdrücken, 0027 Rudern, 0739 Beinpresse.
const NAMES = { '0334': 'Seitheben', '0584': 'Seitheben Maschine', '0025': 'Bankdrücken', '0027': 'Rudern', '0739': 'Beinpresse' }
const nameOf = id => NAMES[id] || id
const T = 1_800_000_000_000
const build = (current, exId, cfg) => ({ id: exId, target: { ...cfg, id: exId }, sets: Array.from({ length: cfg.sets }, () => ({ w: 20, r: cfg.reps, done: false })) })
const buildNew = (exId, cfg) => {
  const c = liveConfig({ sets: 3, reps: 10, weight: 0, mode: 'reps' }, cfg)
  return { id: exId, target: c, sets: Array.from({ length: c.sets }, () => ({ w: 40, r: c.reps, done: false })) }
}
const helpers = { build, buildNew, nameOf, now: () => T + 5 }

const entry = (id, { sg, done = [], sets = 3, warm = 0 } = {}) => ({
  id,
  ...(sg ? { sg } : {}),
  target: { mode: 'reps', sets, reps: 12, weight: 10 },
  sets: [
    ...Array.from({ length: warm }, () => ({ w: 5, r: 10, done: false, phase: 'warmup' })),
    ...Array.from({ length: sets }, (_, i) => ({ w: 10, r: 12, done: done.includes(i) })),
  ],
})
const workout = (entries, cur = 0, extra = {}) => ({ id: 'a1', d: '2026-12-06', start: T - 3_600_000, cur, entries, ...extra })
let n = 0
const op = (o, by = 'Coach') => ({ oid: 'o' + (++n), ts: T, by, ...o })
const run = (a, ops) => applyLiveOps(a, ops, helpers)
const ids = r => r.active.entries.map(e => e.id)

describe('applyLiveOps: Rahmen', () => {
  it('ohne Training oder ohne Aufträge: nichts', () => {
    expect(run(null, [op({ op: 'note', text: 'x' })])).toEqual({ active: null, notices: [], applied: [], moved: null })
    const a = workout([entry('0025')])
    expect(run(a, []).active).toBe(a)
    expect(run(a, null).active).toBe(a)
  })

  it('bestätigte oid wird übersprungen, doppelte im selben Schwung nur einmal', () => {
    const a = workout([entry('0025')], 0, { liveDone: ['x1'] })
    const r0 = run(a, [{ oid: 'x1', ts: T, by: 'Coach', op: 'note', text: 'alt' }])
    expect(r0.active).toBe(a)
    expect(r0.applied).toEqual([])
    const o = op({ op: 'add', exId: '0739' })
    const r = run(a, [o, { ...o }])
    expect(ids(r)).toEqual(['0025', '0739'])
    expect(r.applied).toEqual([o.oid])
    expect(r.active.liveDone).toEqual(['x1', o.oid])
  })

  it('liveDone behält höchstens die letzten 100', () => {
    const old = Array.from({ length: LIVE_DONE_MAX }, (_, i) => 'old' + i)
    const r = run(workout([entry('0025')], 0, { liveDone: old }), [op({ op: 'note', text: 'n' })])
    expect(r.active.liveDone).toHaveLength(LIVE_DONE_MAX)
    expect(r.active.liveDone[0]).toBe('old1')
    expect(r.active.liveDone.at(-1)).toBe(r.applied[0])
  })

  it('Verfall: älter als der Start, Nachtrag oder Bearbeitung → bestätigt ohne Wirkung', () => {
    const a = workout([entry('0025')])
    const old = { ...op({ op: 'add', exId: '0739' }), ts: a.start - 1 }
    let r = run(a, [old])
    expect(ids(r)).toEqual(['0025'])
    expect(r.applied).toEqual([old.oid])
    expect(r.notices).toEqual([])
    expect(r.active.liveDone).toEqual([old.oid])
    for (const extra of [{ backfill: true }, { editingWorkoutId: 'w1' }]) {
      const o = op({ op: 'add', exId: '0739' })
      r = run(workout([entry('0025')], 0, extra), [o])
      expect(ids(r)).toEqual(['0025'])
      expect(r.applied).toEqual([o.oid])
    }
  })

  it('Eingabe bleibt unverändert; unbekannte op: Hinweis, bestätigt', () => {
    const a = workout([entry('0025')])
    const before = JSON.stringify(a)
    const o = op({ op: 'jump', exId: '0025' }, 'Claude')
    const r = run(a, [o, op({ op: 'add', exId: '0739' })])
    expect(JSON.stringify(a)).toBe(before)
    expect(r.notices[0]).toBe('Claude: unbekannter Auftrag „jump“')
    expect(r.applied).toContain(o.oid)
  })

  it('ein Auftrag, der wirft, wird zurückgenommen und bestätigt; die übrigen laufen', () => {
    const boom = { ...helpers, buildNew: () => { throw new Error('x') } }
    const o1 = op({ op: 'add', exId: '0739' }), o2 = op({ op: 'note', text: 'weiter' })
    const r = applyLiveOps(workout([entry('0025')]), [o1, o2], boom)
    expect(ids(r)).toEqual(['0025'])
    expect(r.active.note).toBe('weiter')
    expect(r.applied).toEqual([o1.oid, o2.oid])
    expect(r.notices[0]).toMatch(/^Coach: Auftrag „add“/)
  })
})

describe('swap', () => {
  it('wie der alte Live-Tausch, Hinweis mit by', () => {
    const r = run(workout([entry('0025', { done: [0, 1, 2] }), entry('0334')], 0), [op({ op: 'swap', exId: '0334', newExId: '0584', cfg: { weight: 30 }, note: 'KH belegt' }, 'Claude')])
    expect(ids(r)).toEqual(['0025', '0584'])
    expect(r.active.entries[1].sets.map(s => s.w)).toEqual([30, 30, 30])
    expect(r.active.cur).toBe(0)
    expect(r.notices).toEqual(['Claude: Seitheben → Seitheben Maschine (KH belegt)'])
    expect(r.moved).toEqual([0, 1])
  })

  it('neben erledigte Sätze eingefügt: moved schiebt die Übungen dahinter', () => {
    const r = run(workout([entry('0334', { done: [0] }), entry('0027')], 1), [op({ op: 'swap', exId: '0334', newExId: '0584' })])
    expect(ids(r)).toEqual(['0334', '0584', '0027'])
    expect(r.moved).toEqual([0, 2])
    expect(r.active.cur).toBe(2)
    expect(movedAny(r.moved)).toBe(true)
  })

  it('nicht gefunden / schon erledigt', () => {
    const r = run(workout([entry('0025', { done: [0, 1, 2] })]), [op({ op: 'swap', exId: '0334', newExId: '0584' }), op({ op: 'swap', exId: '0025', newExId: '0584' })])
    expect(r.notices).toEqual(['Coach: Seitheben nicht im Training gefunden', 'Coach: Bankdrücken ist schon erledigt'])
    expect(r.applied).toHaveLength(2)
  })
})

describe('add', () => {
  it('Standard: direkt nach der aktuellen Übung (nach ihrem Supersatz), Auswahl bleibt', () => {
    const a = workout([entry('0025', { sg: 'g' }), entry('0027', { sg: 'g' }), entry('0334')], 0)
    const r = run(a, [op({ op: 'add', exId: '0739' })])
    expect(ids(r)).toEqual(['0025', '0027', '0739', '0334'])
    expect(r.active.cur).toBe(0)
    expect(r.active.entries[2].sg).toBeUndefined()
    expect(r.moved).toEqual([0, 1, 3])
    expect(r.notices).toEqual(['Coach: Beinpresse hinzugefügt'])
  })

  it("pos 'end', Zahl (aus einem Supersatz heraus) und now", () => {
    const a = workout([entry('0025', { sg: 'g' }), entry('0027', { sg: 'g' }), entry('0334')], 2)
    let r = run(a, [op({ op: 'add', exId: '0739', pos: 'end' })])
    expect(ids(r)).toEqual(['0025', '0027', '0334', '0739'])
    expect(r.active.cur).toBe(2)
    r = run(a, [op({ op: 'add', exId: '0739', pos: 2, now: true })])
    expect(ids(r)).toEqual(['0025', '0027', '0739', '0334'])
    expect(r.active.cur).toBe(2)
    expect(r.active.entries[0].sg).toBe('g')
    expect(r.active.entries[1].sg).toBe('g')
    r = run(a, [op({ op: 'add', exId: '0739', pos: 1 })])
    expect(ids(r)).toEqual(['0739', '0025', '0027', '0334'])
    expect(r.active.cur).toBe(3)
  })

  it('cfg im Ziel, Gewicht auf den offenen Arbeitssätzen', () => {
    const r = run(workout([entry('0025')]), [op({ op: 'add', exId: '0739', cfg: { sets: 4, reps: 8, weight: 80 } })])
    const e = r.active.entries[1]
    expect(e.target).toMatchObject({ sets: 4, reps: 8, weight: 80 })
    expect(e.sets.map(s => [s.w, s.r])).toEqual([[80, 8], [80, 8], [80, 8], [80, 8]])
  })

  it('mit dem echten Aufbau der App (freestyle, Verlauf)', () => {
    const S = { unit: 'kg', routines: [], exWeights: {}, customEx: [], bodyweight: [], workouts: [{ id: 'w1', d: '2026-12-01', entries: [{ id: '0739', target: { mode: 'reps', sets: 2, reps: 12, weight: 70 }, sets: [{ w: 70, r: 12, done: true }, { w: 70, r: 12, done: true }] }] }] }
    const real = { ...helpers, buildNew: (exId, cfg, a) => { const st = { ...S, active: a }; return buildAddedEntry(st, exId, cfgOf(addSeedConfig(st, exId), cfg)) } }
    const r = applyLiveOps(workout([entry('0025')]), [op({ op: 'add', exId: '0739', cfg: { weight: 75 } })], real)
    const e = r.active.entries[1]
    expect(e.id).toBe('0739')
    expect(e.target).toMatchObject({ sets: 2, reps: 12, weight: 75 })
    expect(e.sets).toHaveLength(2)
    expect(e.sets.every(s => s.w === 75 && !s.done)).toBe(true)
  })
})

describe('add: Zählweise aus cfg', () => {
  const S = { unit: 'kg', routines: [], exWeights: {}, customEx: [], bodyweight: [], workouts: [] }
  const real = { ...helpers, buildNew: (exId, cfg, a) => { const st = { ...S, active: a }; return buildAddedEntry(st, exId, liveAddConfig(addSeedConfig(st, exId), cfg)) } }

  it('nur Sekunden: gehalten (Plank 10 min), nicht 0 × 10', () => {
    const r = applyLiveOps(workout([entry('0025')]), [op({ op: 'add', exId: '0463', cfg: { sets: 1, sec: 600 } })], real)
    const e = r.active.entries[1]
    expect(e.target).toMatchObject({ mode: 'time', sets: 1, sec: 600 })
    expect(e.sets).toHaveLength(1)
    expect(e.sets[0]).toMatchObject({ sec: 600, done: false })
    expect(e.sets[0].r).toBeUndefined()
  })

  it('liveAddConfig: Wdh. bei gehaltener Übung zählt, Cardio bleibt Cardio, beides genannt ändert nichts', () => {
    expect(liveAddConfig({ sets: 3, sec: 45, weight: 0, mode: 'time' }, { reps: 12 }).mode).toBe('reps')
    expect(liveAddConfig({ sets: 1, min: 20, speed: 8 }, { sec: 600 }).mode).toBeUndefined()
    expect(liveAddConfig({ sets: 3, reps: 10, mode: 'reps' }, { sec: 30, reps: 10 }).mode).toBe('reps')
    expect(liveAddConfig({ sets: 3, reps: 10, mode: 'reps' }, { weight: 20 }).mode).toBe('reps')
  })
})

describe('update', () => {
  it('Ziel und offene Arbeitssätze, erledigte und Aufwärmsätze bleiben; Hinweis mit Ziel', () => {
    const a = workout([entry('0334', { done: [0], warm: 1 })])
    const r = run(a, [op({ op: 'update', exId: '0334', cfg: { reps: 15, weight: 12.5 } }, 'Claude')])
    const e = r.active.entries[0]
    expect(e.target).toMatchObject({ sets: 3, reps: 15, weight: 12.5 })
    expect(e.sets.map(s => [s.w, s.r, !!s.done])).toEqual([[5, 10, false], [10, 12, true], [12.5, 15, false], [12.5, 15, false]])
    expect(r.notices).toEqual(['Claude: Seitheben 3 × 15 @ 12,5 kg'])
  })

  it('sets: mehr hängt offene Sätze an, weniger nimmt offene hinten weg, erledigte nie', () => {
    let r = run(workout([entry('0334', { done: [0] })]), [op({ op: 'update', exId: '0334', cfg: { sets: 5, weight: 11 } })])
    expect(r.active.entries[0].sets.map(s => [s.w, !!s.done])).toEqual([[10, true], [11, false], [11, false], [11, false], [11, false]])
    r = run(workout([entry('0334', { done: [0, 1] })]), [op({ op: 'update', exId: '0334', cfg: { sets: 1 } })])
    expect(r.active.entries[0].sets.map(s => !!s.done)).toEqual([true, true])
    expect(r.active.entries[0].target.sets).toBe(1)
  })

  it('repsMin null nimmt die Spanne heraus', () => {
    const a = workout([entry('0334')])
    a.entries[0].target.repsMin = 8
    const r = run(a, [op({ op: 'update', exId: '0334', cfg: { repsMin: null, reps: 10 } })])
    expect(r.active.entries[0].target.repsMin).toBeUndefined()
  })

  it('nimmt den ersten nicht ganz erledigten Eintrag; unbekannt → Hinweis', () => {
    const r = run(workout([entry('0334', { done: [0, 1, 2] }), entry('0334')]), [op({ op: 'update', exId: '0334', cfg: { weight: 9 } }), op({ op: 'update', exId: '0739', cfg: { weight: 9 } })])
    expect(r.active.entries[0].sets.map(s => s.w)).toEqual([10, 10, 10])
    expect(r.active.entries[1].sets.map(s => s.w)).toEqual([9, 9, 9])
    expect(r.notices[1]).toBe('Coach: Beinpresse nicht im Training gefunden')
  })
})

describe('set', () => {
  it('ändert Satz n, done stempelt die Zeit; n = Anzahl + 1 hängt an', () => {
    const r = run(workout([entry('0334')]), [
      op({ op: 'set', exId: '0334', n: 2, w: 12, r: 10, done: true }),
      op({ op: 'set', exId: '0334', n: 4, w: 8 }),
    ])
    const sets = r.active.entries[0].sets
    expect(sets[1]).toMatchObject({ w: 12, r: 10, done: true, at: T + 5 })
    expect(sets).toHaveLength(4)
    expect(sets[3]).toMatchObject({ w: 8, r: 12, done: false })
    expect(r.notices).toEqual(['Coach: Seitheben Satz 2: 12 kg × 10 ✓', 'Coach: Seitheben Satz 4: 8 kg × 12'])
  })

  it('entry wählt das Vorkommen; fehlender Satz oder Vorkommen → Hinweis', () => {
    const a = workout([entry('0334', { done: [0, 1, 2] }), entry('0025'), entry('0334')])
    const r = run(a, [
      op({ op: 'set', exId: '0334', n: 1, w: 7, entry: 2 }),
      op({ op: 'set', exId: '0334', n: 9, w: 7 }),
      op({ op: 'set', exId: '0334', n: 1, w: 7, entry: 3 }),
    ])
    expect(r.active.entries[2].sets[0].w).toBe(7)
    expect(r.active.entries[0].sets[0].w).toBe(10)
    expect(r.notices.slice(1)).toEqual(['Coach: Seitheben hat keinen Satz 9', 'Coach: Seitheben kommt nur 2× vor'])
  })

  it('Satz einer Übung pro Seite: beide Seiten', () => {
    const a = workout([{ id: '0334', target: { mode: 'reps', sets: 1, reps: 20, side: true }, sets: [{ w: 10, r: 20, done: false, sides: { L: { w: 10, r: 10, done: false }, R: { w: 10, r: 10, done: false } } }] }])
    const r = run(a, [op({ op: 'set', exId: '0334', n: 1, w: 12, r: 16, done: true })])
    const s = r.active.entries[0].sets[0]
    expect(s.sides.L).toMatchObject({ w: 12, r: 8, done: true })
    expect(s.sides.R).toMatchObject({ w: 12, r: 8, done: true })
    expect(s).toMatchObject({ done: true, r: 16, w: 12 })
  })
})

describe('remove', () => {
  it('ohne erledigte Sätze ganz weg; Auswahl und moved ziehen nach; verwaister Supersatz löst sich', () => {
    const a = workout([entry('0025', { sg: 'g' }), entry('0334', { sg: 'g' }), entry('0027')], 2)
    const r = run(a, [op({ op: 'remove', exId: '0334' })])
    expect(ids(r)).toEqual(['0025', '0027'])
    expect(r.active.entries[0].sg).toBeUndefined()
    expect(r.active.cur).toBe(1)
    expect(r.moved).toEqual([0, null, 1])
    expect(r.notices).toEqual(['Coach: Seitheben entfernt'])
  })

  it('mit erledigten Sätzen nur die offenen', () => {
    const r = run(workout([entry('0334', { done: [0], warm: 1 })]), [op({ op: 'remove', exId: '0334' })])
    expect(r.active.entries[0].sets).toEqual([{ w: 10, r: 12, done: true }])
    expect(r.notices).toEqual(['Coach: offene Sätze von Seitheben entfernt'])
    expect(r.moved).toEqual([0])
  })

  it('die aktuelle Übung entfernt: die Auswahl bleibt an ihrer Stelle', () => {
    const r = run(workout([entry('0025'), entry('0334'), entry('0027')], 1), [op({ op: 'remove', exId: '0334' })])
    expect(r.active.cur).toBe(1)
    const r2 = run(workout([entry('0025'), entry('0334')], 1), [op({ op: 'remove', exId: '0334' })])
    expect(r2.active.cur).toBe(0)
  })
})

describe('move', () => {
  it('an Position pos, Auswahl folgt ihrer Übung', () => {
    const r = run(workout([entry('0025'), entry('0334'), entry('0027')], 0), [op({ op: 'move', exId: '0027', pos: 1 })])
    expect(ids(r)).toEqual(['0027', '0025', '0334'])
    expect(r.active.cur).toBe(1)
    expect(r.moved).toEqual([1, 2, 0])
    expect(r.notices).toEqual(['Coach: Rudern an Position 1'])
  })

  it('verlässt den Supersatz und landet nicht mitten in einem', () => {
    const a = workout([entry('0025', { sg: 'g' }), entry('0027', { sg: 'g' }), entry('0739', { sg: 'g' }), entry('0334')], 0)
    let r = run(a, [op({ op: 'move', exId: '0027', pos: 4 })])
    expect(ids(r)).toEqual(['0025', '0739', '0334', '0027'])
    expect(r.active.entries.map(e => e.sg || null)).toEqual(['g', 'g', null, null])
    r = run(a, [op({ op: 'move', exId: '0334', pos: 2 })])
    expect(ids(r)).toEqual(['0025', '0027', '0739', '0334'])
  })
})

describe('superset', () => {
  it('nicht benachbarte Übungen: an die Stelle der vordersten, in Auftragsreihenfolge, eine Gruppe', () => {
    const a = workout([entry('0025'), entry('0739'), entry('0334'), entry('0027')], 1)
    const r = run(a, [op({ op: 'superset', exIds: ['0334', '0025'] })])
    expect(ids(r)).toEqual(['0334', '0025', '0739', '0027'])
    const [g1, g2] = r.active.entries
    expect(g1.sg).toBeTruthy()
    expect(g1.sg).toBe(g2.sg)
    expect(r.active.entries[2].sg).toBeUndefined()
    expect(r.active.cur).toBe(2)
    expect(r.moved).toEqual([1, 2, 0, 3])
    expect(r.notices).toEqual(['Coach: Supersatz Seitheben + Bankdrücken'])
  })

  it('drei Übungen; eine alte Gruppe bleibt mit dem Rest zusammen', () => {
    const a = workout([entry('0025', { sg: 'old' }), entry('0739', { sg: 'old' }), entry('0027', { sg: 'old' }), entry('0334'), entry('0584')], 0)
    const r = run(a, [op({ op: 'superset', exIds: ['0739', '0334', '0584'] })])
    expect(ids(r)).toEqual(['0025', '0027', '0739', '0334', '0584'])
    const sg = r.active.entries.map(e => e.sg)
    expect(sg[0]).toBe('old')
    expect(sg[1]).toBe('old')
    expect(sg[2]).toBeTruthy()
    expect(sg[2]).not.toBe('old')
    expect(new Set(sg.slice(2)).size).toBe(1)
  })

  it('eine Übung fehlt: nichts gruppiert, Hinweis', () => {
    const a = workout([entry('0025'), entry('0334')])
    const r = run(a, [op({ op: 'superset', exIds: ['0025', '0739'] })])
    expect(r.active.entries.every(e => !e.sg)).toBe(true)
    expect(r.notices).toEqual(['Coach: Beinpresse nicht im Training gefunden'])
  })
})

describe('note und Helfer', () => {
  it('note ersetzt, leer löscht', () => {
    let r = run(workout([entry('0025')], 0, { note: 'alt' }), [op({ op: 'note', text: ' Knie zwickt ' }, 'Claude')])
    expect(r.active.note).toBe('Knie zwickt')
    expect(r.notices).toEqual(['Claude: Notiz „Knie zwickt“'])
    r = run(workout([entry('0025')], 0, { note: 'alt' }), [op({ op: 'note', text: '' })])
    expect(r.active.note).toBeUndefined()
  })

  it('liveConfig und targetText', () => {
    expect(liveConfig({ sets: 3, reps: 10, repsMin: 8, weight: 5 }, { reps: 8, weight: null, sets: 99 })).toEqual({ sets: 3, reps: 8, weight: 0 })
    expect(targetText({ sets: 3, reps: 12, repsMin: 8, weight: 22.5 }, 'reps')).toBe('3 × 8–12 @ 22,5 kg')
    expect(targetText({ sets: 3, sec: 45 }, 'time')).toBe('3 × 45 s')
    expect(targetText({ sets: 1, min: 20 }, 'cardio')).toBe('1 × 20 min')
    expect(movedAny([0, 1])).toBe(false)
    expect(movedAny(null)).toBe(false)
  })
})

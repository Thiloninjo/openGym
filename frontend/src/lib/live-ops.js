// Thilos Fork: Live-Aufträge von Coach und Claude im laufenden Training
// (thilo/docs/2026-12-06-live-session.md).
//
// Die App spiegelt `S.active` auf den Server (lib/live-mirror.js) und bekommt mit jeder Antwort die
// offenen Aufträge zurück. Dieses Modul ist rein: laufendes Training + Aufträge → neues Training,
// Hinweise, die verarbeiteten `oid`s (stehen danach in `active.liveDone`, so bestätigt der nächste
// Spiegel sie) und die Abbildung alter → neuer Index für die Pause, die an einer Übung hängt.
import { fullyDone, swapOne, withWeight } from './coach-live.js'
import { appendSet } from './active-exercise-add.js'
import { cleanupSg, modeOf, pairAdjacent, setSpanAt, setsFromRows, supersetUnits } from './history.js'
import { insertionIndexAfterCurrentUnit } from './supersetFlow.js'
import { hasCompletedWork, isSideSet, isWarmupRow, setSideField, WEIGHT_ORIGIN_MANUAL } from './workout-model.js'

export const LIVE_DONE_MAX = 100

const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v)
const isId = v => typeof v === 'string' && v.length > 0
const clone = v => JSON.parse(JSON.stringify(v))
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi
const isNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const fmt = v => String(Math.round(Number(v) * 100) / 100).replace('.', ',')
const modeOfEntry = e => modeOf({ ...(e?.target || {}), id: e?.id })
// Ein offener Arbeitssatz: kein Aufwärmsatz, nichts davon erledigt (auch keine Seite).
const openWork = s => !!s && !isWarmupRow(s) && !hasCompletedWork(s)

/**
 * Das Ziel `base` mit `cfg` eines Auftrags darüber (sets, reps, repsMin, weight, sec, min, speed;
 * `null` nimmt repsMin heraus und setzt weight auf 0). Werte außerhalb der Grenzen fallen weg.
 */
export function liveConfig(base, cfg) {
  const out = { ...(isMap(base) ? base : {}) }
  if (!isMap(cfg)) return out
  if (isInt(cfg.sets, 1, 20)) out.sets = cfg.sets
  if (isInt(cfg.reps, 1, 100)) out.reps = cfg.reps
  if (cfg.repsMin === null) delete out.repsMin
  else if (isInt(cfg.repsMin, 1, 100)) out.repsMin = cfg.repsMin
  if (Number(out.repsMin) >= Number(out.reps)) delete out.repsMin
  if (cfg.weight === null) out.weight = 0
  else if (isNum(cfg.weight, 0, 1000)) out.weight = cfg.weight
  if (isInt(cfg.sec, 1, 3600)) out.sec = cfg.sec
  if (isNum(cfg.min, 1, 600)) out.min = cfg.min
  if (isNum(cfg.speed, 0, 50)) out.speed = cfg.speed
  return out
}

/**
 * Das Ziel einer per `add` neu eingefügten Übung: `liveConfig` und dazu die Zählweise aus `cfg`.
 * Nennt der Auftrag nur Sekunden (keine Wdh.), wird gehalten statt gezählt (Plank 10 min =
 * `{sets: 1, sec: 600}`); nennt er nur Wdh. bei einer sonst gehaltenen Übung, wird gezählt.
 * Cardio bleibt Cardio. Ohne diese Ableitung kam eine Plank als „0 × 10“ an.
 */
export function liveAddConfig(base, cfg) {
  const out = liveConfig(base, cfg)
  if (!isMap(cfg)) return out
  const b = isMap(base) ? base : {}
  if (b.mode === 'cardio' || (b.mode === undefined && b.min !== undefined)) return out
  const hasSec = isInt(cfg.sec, 1, 3600), hasReps = isInt(cfg.reps, 1, 100)
  if (hasSec && !hasReps) out.mode = 'time'
  else if (hasReps && !hasSec && out.mode === 'time') out.mode = 'reps'
  return out
}

// Gewicht aus cfg (null = 0), oder undefined, wenn cfg keins nennt.
const weightOf = cfg => (cfg?.weight === null ? 0 : isNum(cfg?.weight, 0, 1000) ? cfg.weight : undefined)

// Ein offener Arbeitssatz mit den Werten aus cfg, je nach Zählweise der Übung.
function rowWithCfg(row, cfg, mode) {
  const w = weightOf(cfg)
  if (isSideSet(row)) {
    let out = row
    if (w !== undefined) { out = setSideField(out, 'L', 'w', w); out = setSideField(out, 'R', 'w', w) }
    if (isInt(cfg.reps, 1, 100)) {
      const half = Math.round(cfg.reps / 2)
      out = setSideField(out, 'L', 'r', half); out = setSideField(out, 'R', 'r', half)
    }
    return out
  }
  const out = { ...row }
  if (mode === 'cardio') {
    if (isNum(cfg.min, 1, 600)) out.min = cfg.min
    if (isNum(cfg.speed, 0, 50)) out.speed = cfg.speed
    return out
  }
  if (w !== undefined && (typeof row.w === 'number' || w > 0)) out.w = w
  if (mode === 'time') {
    if (isInt(cfg.sec, 1, 3600)) { out.sec = cfg.sec; delete out.planSec }
  } else if (isInt(cfg.reps, 1, 100)) out.r = cfg.reps
  return out
}

// Die Anzahl der Arbeitssätze auf `n`: neue offene Sätze hinten an (wie „Satz hinzufügen“, mit den
// Werten aus cfg), oder offene Sätze hinten weg. Erledigte Sätze bleiben immer.
function resizeSets(e, n, cfg) {
  const cfgOf = () => ({ ...(e.target || {}), id: e.id })
  const workCount = () => setsFromRows(cfgOf(), e.sets.filter(s => !isWarmupRow(s)).length)
  const mode = modeOfEntry(e)
  let guard = 0
  while (workCount() < n && guard++ < 40) {
    const before = e.sets.length
    e.sets = appendSet(e)
    for (let i = before; i < e.sets.length; i++) e.sets[i] = rowWithCfg(e.sets[i], cfg, mode)
  }
  while (workCount() > n && guard++ < 80) {
    let i = e.sets.length - 1
    while (i >= 0 && !openWork(e.sets[i])) i--
    if (i < 0) break
    const [start, count] = setSpanAt(e.sets, i)
    if (e.sets.slice(start, start + count).some(s => !openWork(s))) break
    e.sets.splice(start, count)
  }
}

// Ein Satz nach dem Auftrag `set`.
function patchRow(row, op, now) {
  let out = row
  if (isSideSet(out)) {
    if (op.w !== undefined) { out = setSideField(out, 'L', 'w', op.w); out = setSideField(out, 'R', 'w', op.w) }
    if (op.r !== undefined) { const half = Math.round(op.r / 2); out = setSideField(out, 'L', 'r', half); out = setSideField(out, 'R', 'r', half) }
    if (typeof op.done === 'boolean') {
      const was = out.done
      out = setSideField(out, 'L', 'done', op.done); out = setSideField(out, 'R', 'done', op.done)
      if (op.done && !was) out = { ...out, at: now }
    }
    return out
  }
  out = { ...out }
  if (op.w !== undefined) { out.w = op.w; out.weightOrigin = WEIGHT_ORIGIN_MANUAL }
  if (op.r !== undefined) out.r = op.r
  if (op.sec !== undefined) { out.sec = op.sec; delete out.planSec }
  if (op.min !== undefined) out.min = op.min
  if (typeof op.done === 'boolean') {
    if (op.done && !out.done) out.at = now
    out.done = op.done
    if (op.done) delete out.planSec
  }
  return out
}

/** „3 × 12 @ 10 kg“, „3 × 0:45“ → „3 × 45 s“, „1 × 20 min“: das Ziel eines Eintrags für den Hinweis. */
export function targetText(target, mode, unit = 'kg') {
  const tg = isMap(target) ? target : {}
  const n = Number(tg.sets) > 0 ? tg.sets : 1
  const w = Number(tg.weight) > 0 ? ` @ ${fmt(tg.weight)} ${unit}` : ''
  if (mode === 'cardio') return `${n} × ${fmt(tg.min || 20)} min`
  if (mode === 'time') return `${n} × ${tg.sec || 45} s${w}`
  const reps = Number(tg.repsMin) > 0 && tg.repsMin < tg.reps ? `${tg.repsMin}–${tg.reps}` : `${tg.reps ?? '?'}`
  return `${n} × ${reps}${w}`
}

// Ein Satz für den Hinweis: „12,5 kg × 10“, „45 s“, „20 min“.
function rowText(row, mode, unit) {
  if (!row) return ''
  if (mode === 'cardio') return `${fmt(row.min || 0)} min`
  if (mode === 'time') return `${row.sec ?? '?'} s${Number(row.w) > 0 ? ` @ ${fmt(row.w)} ${unit}` : ''}`
  return `${fmt(row.w || 0)} ${unit} × ${row.r ?? '?'}`
}

/**
 * Wendet die Live-Aufträge `ops` der Reihe nach auf das laufende Training `active` an.
 *
 * `helpers`:
 *   - `build(current, newExId, cfg, a)` baut den Ersatz für `swap` wie der manuelle Tausch;
 *   - `buildNew(exId, cfg, a)` baut den neuen Eintrag für `add` wie „Übung hinzufügen“
 *     (lib/active-exercise-add.js), mit `cfg` des Auftrags im Ziel;
 *   - `nameOf(id)` der Name, wie die Oberfläche ihn zeigt; `unit` die Gewichtseinheit;
 *   - `now()` die Zeit für einen abgehakten Satz.
 *
 * Zurück `{active, notices, applied, moved}`. `active` ist ein neues Objekt, wenn ein Auftrag
 * verarbeitet wurde (sonst das übergebene); `applied` die verarbeiteten `oid`s, auch die, die nicht
 * passten oder verfallen sind; sie stehen danach in `active.liveDone` (höchstens die letzten 100).
 * `moved[alt] = neu` (oder null für entfernt) für jeden Index des alten Trainings, null, wenn nichts
 * verarbeitet wurde.
 */
export function applyLiveOps(active, ops, helpers = {}) {
  const none = { active, notices: [], applied: [], moved: null }
  if (!isMap(active) || !Array.isArray(active.entries) || !Array.isArray(ops)) return none
  const done = new Set(Array.isArray(active.liveDone) ? active.liveDone : [])
  const todo = []
  for (const op of ops) {
    if (!isMap(op) || !isId(op.oid) || done.has(op.oid)) continue
    done.add(op.oid)
    todo.push(op)
  }
  if (!todo.length) return none

  const nameOf = typeof helpers.nameOf === 'function' ? helpers.nameOf : x => x
  const unit = helpers.unit === 'lb' ? 'lb' : 'kg'
  const now = typeof helpers.now === 'function' ? helpers.now : () => Date.now()
  const build = typeof helpers.build === 'function' ? helpers.build : null
  const buildNew = typeof helpers.buildNew === 'function' ? helpers.buildNew : null
  const expiredAll = !!active.backfill || active.editingWorkoutId != null
  const start = Number(active.start) > 0 ? Number(active.start) : 0

  let a = clone(active)
  // Je Platz in a.entries ein Schlüssel: woher der Eintrag kommt (alter Index oder null für neu).
  // Alle Umstellungen gehen über die Helfer unten, damit Schlüssel und Einträge gleich laufen.
  let keys = a.entries.map((_, i) => ({ o: i }))
  const notices = []
  const applied = []

  const curKey = () => (Number.isInteger(a.cur) ? keys[a.cur] : undefined)
  // Die Auswahl bleibt auf ihrer Übung; ist die weg, bleibt sie an ihrer Stelle (wie beim Entfernen).
  const followCur = (key, oldCur) => {
    if (!Number.isInteger(oldCur)) return
    const k = key ? keys.indexOf(key) : -1
    a.cur = k >= 0 ? k : Math.max(0, Math.min(oldCur, a.entries.length - 1))
  }
  const insertAt = (i, entry, key = { o: null }) => { a.entries.splice(i, 0, entry); keys.splice(i, 0, key) }
  const takeAt = i => { const [entry] = a.entries.splice(i, 1); const [key] = keys.splice(i, 1); return { entry, key } }
  // Eine Einfügestelle mitten in einem Supersatz rückt ans Ende dieses Supersatzes.
  const outsideUnit = i => {
    let at = Math.max(0, Math.min(i, a.entries.length))
    while (at > 0 && at < a.entries.length && a.entries[at - 1]?.sg && a.entries[at - 1].sg === a.entries[at]?.sg) at++
    return at
  }
  const findOpen = exId => a.entries.findIndex(e => e?.id === exId && !fullyDone(e))
  const missing = (by, exId) => (a.entries.some(e => e?.id === exId)
    ? `${by}: ${nameOf(exId)} ist schon erledigt`
    : `${by}: ${nameOf(exId)} nicht im Training gefunden`)

  const handlers = {
    swap(op, by) {
      if (!isId(op.exId) || !isId(op.newExId) || !build) return `${by}: Tausch ohne Übung`
      const idx = findOpen(op.exId)
      if (idx < 0) return missing(by, op.exId)
      const res = swapOne(a, idx, op.newExId, op.cfg, (current, exId, cfg) => build(current, exId, cfg, a))
      if (!res) return `${by}: ${nameOf(op.exId)} konnte nicht getauscht werden`
      if (res.inserted) keys.splice(res.index, 0, { o: null })
      // Sekunden, Minuten und Tempo kennt der alte Tausch nicht: hier aufs neue Ziel und die offenen Sätze.
      if (isMap(op.cfg) && (op.cfg.sec !== undefined || op.cfg.min !== undefined || op.cfg.speed !== undefined)) {
        const e = a.entries[res.index]
        const extra = { sec: op.cfg.sec, min: op.cfg.min, speed: op.cfg.speed }
        e.target = liveConfig(e.target, extra)
        const mode = modeOfEntry(e)
        e.sets = (e.sets || []).map(s => (openWork(s) ? rowWithCfg(s, extra, mode) : s))
      }
      const note = typeof op.note === 'string' && op.note.trim() ? ` (${op.note.trim()})` : ''
      return `${by}: ${nameOf(op.exId)} → ${nameOf(op.newExId)}${note}`
    },

    add(op, by) {
      if (!isId(op.exId) || !buildNew) return `${by}: Hinzufügen ohne Übung`
      let entry = buildNew(op.exId, isMap(op.cfg) ? op.cfg : {}, a)
      if (!isMap(entry)) return `${by}: ${nameOf(op.exId)} konnte nicht hinzugefügt werden`
      const w = weightOf(op.cfg)
      if (w !== undefined) entry = withWeight(entry, w)
      const len = a.entries.length
      let at
      if (op.pos === 'end') at = len
      else if (Number.isInteger(op.pos)) at = outsideUnit(op.pos - 1)
      else at = Number.isInteger(a.cur) ? insertionIndexAfterCurrentUnit(supersetUnits(a.entries), a.cur, len) : len
      const key = curKey(), oldCur = a.cur
      insertAt(at, entry)
      if (op.now === true) a.cur = at
      else followCur(key, oldCur)
      return `${by}: ${nameOf(op.exId)} hinzugefügt`
    },

    update(op, by) {
      if (!isId(op.exId) || !isMap(op.cfg)) return `${by}: Änderung ohne Übung`
      const idx = findOpen(op.exId)
      if (idx < 0) return missing(by, op.exId)
      const e = a.entries[idx]
      e.target = liveConfig(e.target, op.cfg)
      const mode = modeOfEntry(e)
      e.sets = (Array.isArray(e.sets) ? e.sets : []).map(s => (openWork(s) ? rowWithCfg(s, op.cfg, mode) : s))
      if (isInt(op.cfg.sets, 1, 20)) resizeSets(e, op.cfg.sets, op.cfg)
      return `${by}: ${nameOf(op.exId)} ${targetText(e.target, mode, unit)}`
    },

    set(op, by) {
      if (!isId(op.exId) || !Number.isInteger(op.n) || op.n < 1) return `${by}: Satz ohne Übung`
      const at = []
      a.entries.forEach((e, i) => { if (e?.id === op.exId) at.push(i) })
      if (!at.length) return `${by}: ${nameOf(op.exId)} nicht im Training gefunden`
      const k = Number.isInteger(op.entry) ? at[op.entry - 1] : at[0]
      if (k === undefined) return `${by}: ${nameOf(op.exId)} kommt nur ${at.length}× vor`
      const e = a.entries[k]
      if (!Array.isArray(e.sets)) e.sets = []
      if (op.n === e.sets.length + 1) e.sets = appendSet(e)
      else if (op.n > e.sets.length) return `${by}: ${nameOf(op.exId)} hat keinen Satz ${op.n}`
      const patch = {}
      if (isNum(op.w, 0, 1000)) patch.w = op.w
      if (isInt(op.r, 0, 200)) patch.r = op.r
      if (isInt(op.sec, 0, 3600)) patch.sec = op.sec
      if (isNum(op.min, 0, 600)) patch.min = op.min
      if (typeof op.done === 'boolean') patch.done = op.done
      e.sets[op.n - 1] = patchRow(e.sets[op.n - 1], patch, now())
      const tail = op.done === true ? ' ✓' : op.done === false ? ' (offen)' : ''
      return `${by}: ${nameOf(op.exId)} Satz ${op.n}: ${rowText(e.sets[op.n - 1], modeOfEntry(e), unit)}${tail}`
    },

    remove(op, by) {
      if (!isId(op.exId)) return `${by}: Entfernen ohne Übung`
      const idx = findOpen(op.exId)
      if (idx < 0) return missing(by, op.exId)
      const e = a.entries[idx]
      const sets = Array.isArray(e.sets) ? e.sets : []
      if (sets.some(hasCompletedWork)) {
        e.sets = sets.filter(s => hasCompletedWork(s))
        return `${by}: offene Sätze von ${nameOf(op.exId)} entfernt`
      }
      const key = curKey(), oldCur = a.cur
      takeAt(idx)
      cleanupSg(a.entries)
      followCur(key, oldCur)
      return `${by}: ${nameOf(op.exId)} entfernt`
    },

    move(op, by) {
      if (!isId(op.exId) || !Number.isInteger(op.pos) || op.pos < 1) return `${by}: Verschieben ohne Ziel`
      const idx = findOpen(op.exId)
      if (idx < 0) return missing(by, op.exId)
      const key = curKey(), oldCur = a.cur
      const { entry, key: k } = takeAt(idx)
      // Allein verschoben verlässt die Übung ihren Supersatz (die übrigen bleiben eine Gruppe, wenn
      // sie noch zu zweit sind).
      delete entry.sg
      cleanupSg(a.entries)
      const at = outsideUnit(op.pos - 1)
      insertAt(at, entry, k)
      followCur(key, oldCur)
      return `${by}: ${nameOf(op.exId)} an Position ${at + 1}`
    },

    superset(op, by) {
      const ids = Array.isArray(op.exIds) ? op.exIds.filter(isId) : []
      if (ids.length < 2 || ids.length > 4 || new Set(ids).size !== ids.length) return `${by}: Supersatz braucht 2–4 verschiedene Übungen`
      const idxs = ids.map(findOpen)
      const lost = ids.find((_, i) => idxs[i] < 0)
      if (lost !== undefined) return missing(by, lost)
      const key = curKey(), oldCur = a.cur
      const first = Math.min(...idxs)
      // Die Übungen verlassen ihre alten Gruppen und stehen dann in der Reihenfolge des Auftrags
      // beisammen, an der Stelle der vordersten; dann wie „Mit nächster verbinden“ gepaart.
      const members = ids.map((_, i) => ({ entry: a.entries[idxs[i]], key: keys[idxs[i]] }))
      for (const i of [...idxs].sort((x, y) => y - x)) takeAt(i)
      members.forEach(m => { delete m.entry.sg })
      cleanupSg(a.entries)
      const at = outsideUnit(first)
      members.forEach((m, j) => insertAt(at + j, m.entry, m.key))
      for (let j = 0; j < members.length - 1; j++) a.entries = pairAdjacent(a.entries, at + j, at + j + 1)
      followCur(key, oldCur)
      return `${by}: Supersatz ${ids.map(nameOf).join(' + ')}`
    },

    note(op, by) {
      const text = typeof op.text === 'string' ? op.text.trim() : ''
      if (text) a.note = text; else delete a.note
      return text ? `${by}: Notiz „${text.length > 60 ? text.slice(0, 57) + '…' : text}“` : `${by}: Notiz gelöscht`
    },
  }

  for (const op of todo) {
    applied.push(op.oid)
    if (expiredAll || (start && Number(op.ts) > 0 && Number(op.ts) < start)) continue
    const by = op.by === 'Claude' ? 'Claude' : 'Coach'
    const handler = Object.hasOwn(handlers, op.op) ? handlers[op.op] : null
    if (!handler) { notices.push(`${by}: unbekannter Auftrag „${String(op.op)}“`); continue }
    // Ein Auftrag, der unterwegs scheitert, hinterlässt nichts Halbes.
    const saved = { a: clone(a), keys: keys.slice() }
    try {
      const notice = handler(op, by)
      if (notice) notices.push(notice)
    } catch (e) {
      a = saved.a
      keys = saved.keys
      notices.push(`${by}: Auftrag „${op.op}“ ging nicht`)
      if (typeof helpers.onError === 'function') helpers.onError(e, op)
    }
  }

  a.liveDone = [...(Array.isArray(active.liveDone) ? active.liveDone : []), ...applied].slice(-LIVE_DONE_MAX)
  const moved = active.entries.map(() => null)
  keys.forEach((k, i) => { if (k.o != null) moved[k.o] = i })
  return { active: a, notices, applied, moved }
}

/** Ob `moved` etwas verschiebt oder entfernt. */
export function movedAny(moved) {
  return Array.isArray(moved) && moved.some((to, from) => to !== from)
}

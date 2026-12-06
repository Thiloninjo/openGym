// Adding an exercise to the running session: the button under the session and the ⋯ menu's Add
// (views/Workout.jsx), and Thilo's fork's live orders from the Coach and Claude (lib/live-ops.js),
// build the entry here, so the two cannot drift apart. So is "Add set" below an exercise.
import { buildSets, applyIntensifierPlan, defaultConfig, freestyleConfig, modeOf, isPerSide } from './history.js'
import { weightIncrement, defaultIncrement } from './progression.js'
import { sessionHistory } from './backfill.js'
import { withMeaning, historyAs, dbLoadFor, ownedWeightsFor } from './dumbbells.js'
import { dropGrid } from './plates.js'
import { buildPlannedEntry, builtOutOfProgression } from './session-start.js'
import { joinSessionNoProg } from './session-noprog.js'
import { inclineFrom } from './incline.js'
import { isSideSet, makeSideSet } from './workout-model.js'

/** The routine of the current unit of `st.active` (null in freestyle) and the current entry. */
export function addContext(st) {
  const a = st?.active
  const curEntry = a && Array.isArray(a.entries) ? a.entries[a.cur] : null
  const curRid = curEntry?.rid
  const routine = curRid ? (st.routines || []).find(r => r.id === curRid) || null : null
  return { curEntry, curRid, routine }
}

/**
 * The config a quick add starts from: freestyle reproduces the last target trained, a planned
 * session the exercise's default (its routine's prescription comes in buildAddedEntry).
 */
export function addSeedConfig(st, exId) {
  const { routine } = addContext(st)
  const base = { id: exId, ...defaultConfig(exId) }
  return routine ? defaultConfig(exId) : freestyleConfig(sessionHistory(st), base)
}

/**
 * The entry for exercise `exId` set up as `cfg`, added to `st.active` after its current unit.
 *
 * A freehand add inherits the current unit's routine (its `rid`) so it lands in that routine's
 * block in a combined session and gets a real prescription; a routine-less freestyle session has
 * no `rid` to inherit. It inherits the block's `noProg` too: an exercise added to a rehab or
 * deload routine's block is kept out of progression like the rest of it. An exercise kept out by
 * hand (its ⋯ menu) is that exercise's own choice for today and is not passed on; a session kept
 * out as a whole (the header ⋮) takes the new one with it (joinSessionNoProg).
 */
export function buildAddedEntry(st, exId, cfg) {
  const { curEntry, curRid, routine } = addContext(st)
  const freestyle = !routine
  const noProg = !freestyle && builtOutOfProgression(curEntry, routine)
  const full = { ...cfg, id: exId }
  // A planned session builds the exercise the way its routine would (prescription, reps
  // source, target); freestyle reproduces what you did last time.
  // Read from before the session's day when it is logged into the past (sessionHistory).
  const past = sessionHistory(st)
  // Freestyle stamps the meaning of a dumbbell weight and reads last time in it, the way
  // buildPlannedEntry does for a planned exercise (lib/dumbbells.js).
  const built = freestyle
    ? { target: withMeaning(st, cfg, exId), plan: null, sets: applyIntensifierPlan(buildSets(historyAs(past, exId, dbLoadFor(st, full)), full, {
      step: modeOf(full) === 'reps' ? (ownedWeightsFor(st, full) || weightIncrement(full, st.unit)) : defaultIncrement(exId, st.unit), preferLast: true,
    }), full, dropGrid(st, full)) }
    : buildPlannedEntry(past, full, routine, { noProg })
  return joinSessionNoProg(st.active, { id: exId, ...built, ...(curRid ? { rid: curRid } : {}), ...(noProg ? { noProg: true } : {}) })
}

/** "Add set": the entry's sets with one more, copied from the last one (or the target). */
export function appendSet(e) {
  const sets = Array.isArray(e?.sets) ? e.sets.slice() : []
  const target = e?.target || {}
  const l = sets[sets.length - 1]
  const m = modeOf({ ...target, id: e?.id })
  if (m === 'cardio') sets.push({ min: l ? l.min : (target.min || 20), speed: l ? l.speed : (target.speed || 8), ...inclineFrom(l), done: false })
  else if (m === 'time') {
    const sec = l ? l.sec : (target.sec || 45)
    const w = l ? (l.w || 0) : (target.weight || 0)
    // A timed per-side exercise is planned in pairs (buildWorkSets), so one more "set" is one
    // more hold on each side, not a lone row an L/R count would fall out of sync with.
    if (isPerSide({ ...target, id: e?.id })) sets.push({ sec, w, done: false, side: 'L' }, { sec, w, done: false, side: 'R' })
    else sets.push({ sec, w, done: false })
  }
  else {
    // An extra set past a pyramid copies the last one's target, Max included.
    const row = { w: l ? l.w : 0, r: l ? l.r : target.reps, done: false, ...(l && l.max ? { max: true } : {}) }
    // A unilateral exercise keeps adding per-side rows (issue #60): seed each side from the
    // previous set's own side when it had one, else split the row's total evenly.
    sets.push(isPerSide({ ...target, id: e?.id })
      ? (l && isSideSet(l)
        ? makeSideSet({ w: l.sides.L.w, r: (l.sides.L.r || 0) * 2 })
        : makeSideSet(row))
      : row)
  }
  return sets
}

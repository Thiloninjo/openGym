// Thilos Fork: Sprint-Ansicht (thilo/docs/2026-11-25-sprint-ansicht.md).
//
// Vollbild über dem Training, solange die aktuelle Übung der Sprint ist (#5216 als Zeit-Satz):
// eine große Zeit und ein großer runder Knopf, wie bei einer Stoppuhr. Sie nutzt die normalen
// Zeit-Sätze der App: Start = Zeit-Satz starten, Stopp = vorzeitig fertig, danach läuft die
// normale Satzpause. Mit Auto-Weiter startet der nächste Sprint am Ende der Pause von selbst
// (die letzten drei Sekunden zeigt die Ansicht groß 3-2-1, die Pause piept dabei schon).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useUI } from '../store/useUI.js'
import { useStore } from '../store/useStore.js'
import { vibrate } from '../lib/sound.js'
import './SprintView.css'

export const SPRINT_EX_ID = '5216'
const AUTO_KEY = 'thilo.sprintAuto'

const readAuto = () => { try { return localStorage.getItem(AUTO_KEY) !== '0' } catch (e) { return true } }
const writeAuto = v => { try { localStorage.setItem(AUTO_KEY, v ? '1' : '0') } catch (e) { /* */ } }

// Ein Zeit-Satz auf dem Sprint: an ihm hängt die Ansicht.
export const isSprintEntry = (entry, mode) => !!entry && String(entry.id) === SPRINT_EX_ID && mode === 'time'

const mmss = sec => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')

// Zehntel aus endsAt, damit die Zahl im Lauf sichtbar läuft; der Store tickt nur sekündlich.
function useTenths(endsAt, running) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(id)
  }, [running, endsAt])
  return running ? Math.max(0, endsAt - now) : null
}

export default function SprintView({ entryIdx, onStart, onClose }) {
  const entry = useStore(s => s.S.active?.entries?.[entryIdx])
  const work = useUI(s => s.work)
  const timer = useUI(s => s.timer)
  const { finishWorkEarly, stopWork, addRest } = useUI()
  const [auto, setAuto] = useState(readAuto)
  const autoFor = useRef(null)

  const sets = entry?.sets || []
  const n = sets.length
  const doneN = sets.filter(s => s.done).length
  const next = sets.findIndex(s => !s.done)
  const myWork = work && work.owner && work.owner.idx === entryIdx ? work : null
  const rest = !myWork && timer && timer.kind !== 'switch' ? timer : null
  const planSec = next >= 0 ? (sets[next].planSec || sets[next].sec || 15) : 0

  const msLeft = useTenths(myWork?.endsAt, !!myWork && myWork.left > 0)

  // Auto-Weiter: endet die Pause, während die Ansicht offen und sichtbar ist, startet der nächste
  // Sprint. Eine Pause, die bei gesperrtem Handy ablief, startet nichts von selbst (Date-Prüfung).
  useEffect(() => {
    if (!auto || !rest || !rest.ready || next < 0) return
    if (autoFor.current === rest.endsAt) return
    if (typeof document !== 'undefined' && document.hidden) return
    if (Date.now() - rest.endsAt > 2500) return
    autoFor.current = rest.endsAt
    vibrate([60, 40, 120])
    onStart(next)
  }, [auto, rest?.ready, rest?.endsAt, next])

  // 3-2-1 mit kurzem Impuls (der Piepton kommt schon aus der Pause selbst).
  const countdown = auto && rest && !rest.ready && !rest.paused && next >= 0 && rest.left <= 3 && rest.left > 0 ? rest.left : null
  useEffect(() => { if (countdown) vibrate(40) }, [countdown])

  const toggleAuto = () => { const v = !auto; setAuto(v); writeAuto(v) }

  let phase, big, sub
  if (myWork) {
    phase = 'work'
    if (myWork.left <= 0 && myWork.overtime) big = '+' + mmss(-myWork.left)
    else { const ms = msLeft ?? myWork.left * 1000; big = Math.floor(ms / 1000) + ',' + Math.floor((ms % 1000) / 100) }
    sub = 'Sprint ' + Math.min(doneN + 1, n) + ' / ' + n
  } else if (next < 0) {
    phase = 'done'; big = n + ' / ' + n; sub = 'Alle Sprints geschafft'
  } else if (countdown) {
    phase = 'count'; big = String(countdown); sub = 'Gleich geht’s los'
  } else if (rest) {
    phase = 'rest'; big = rest.ready ? '0:00' : mmss(rest.left); sub = (rest.ready ? 'Pause vorbei' : rest.paused ? 'Pause angehalten' : 'Pause') + ' · nächster: Sprint ' + (doneN + 1) + ' / ' + n
  } else {
    phase = 'idle'; big = planSec + ',0'; sub = 'Sprint ' + (doneN + 1) + ' / ' + n
  }

  // Als Portal an body: kein Vorfahr mit transform (Swipe-Karten) kann das fixed verschieben.
  return createPortal(
    <div className={'sprintv sv-' + phase} role="dialog" aria-label="Sprint-Ansicht">
      <div className="sv-top">
        <button type="button" className="sv-link" onClick={onClose}>Liste</button>
        <button type="button" className={'sv-auto' + (auto ? ' on' : '')} aria-pressed={auto} onClick={toggleAuto}>
          Auto-Weiter {auto ? 'an' : 'aus'}
        </button>
      </div>

      <div className="sv-dots" aria-hidden="true">
        {sets.map((s, i) => <i key={i} className={s.done ? 'd' : i === next ? 'c' : ''} />)}
      </div>

      <div className="sv-clock">
        <div className="sv-label">{phase === 'work' ? 'Sprint' : phase === 'idle' ? 'Bereit' : phase === 'done' ? 'Fertig' : phase === 'count' ? 'Achtung' : 'Pause'}</div>
        <div className="sv-big" aria-live="off">{big}</div>
        <div className="sv-sub">{sub}</div>
      </div>

      <div className="sv-btns">
        {phase === 'work' ? <>
          <button type="button" className="sv-round sv-gray" onClick={stopWork}>Abbruch</button>
          <button type="button" className="sv-round sv-red" onClick={finishWorkEarly}>Stopp</button>
        </> : phase === 'done' ? <>
          <span />
          <button type="button" className="sv-round sv-gray" onClick={onClose}>Zur Liste</button>
        </> : <>
          {rest && !rest.ready
            ? <button type="button" className="sv-round sv-gray" onClick={() => addRest(15)}>+15 s</button>
            : <span />}
          <button type="button" className="sv-round sv-green" onClick={() => onStart(next)}>Start</button>
        </>}
      </div>
    </div>,
    document.body,
  )
}

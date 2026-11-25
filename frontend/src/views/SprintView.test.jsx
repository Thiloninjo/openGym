// @vitest-environment happy-dom
// Thilos Fork: Sprint-Ansicht gegen den echten Store und die echten Timer.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Workout from './Workout.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { setThiloRules } from '../lib/thilo-rules.js'

vi.mock('../lib/sound.js', () => ({ beep: vi.fn(), chime: vi.fn(), vibrate: vi.fn(), alertBuzz: vi.fn(), unlock: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), appBase: () => '/' }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const clone = value => JSON.parse(JSON.stringify(value))
const sprint = () => ({ id: '5216', target: { mode: 'time', sets: 3, sec: 15 }, sets: [0, 1, 2].map(() => ({ sec: 15, w: 0, done: false })) })

let root, container
function render(entries) {
  const S = clone(DEF)
  S.sound = true
  S.restSec = 30
  S.active = { id: 'sprint-test', d: '2026-11-25', start: Date.now(), routineId: null, name: 'Sprints', bw: null, cur: 0, entries }
  useStore.setState({ S, user: null })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<MemoryRouter><Workout /></MemoryRouter>))
}
const view = () => document.querySelector('.sprintv')
const btn = label => [...document.querySelectorAll('.sprintv button')].find(b => b.textContent.trim() === label)
const done = () => useStore.getState().S.active.entries[0].sets.map(s => s.done)

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  setThiloRules(true)
  useUI.setState({ sheets: [], toastMsg: '', timer: null, work: null })
})
afterEach(() => {
  if (root) act(() => root.unmount())
  if (container) container.remove()
  useUI.getState().stopRest()
  useUI.getState().stopWork()
  vi.clearAllTimers()
  vi.useRealTimers()
  setThiloRules(false)
})

describe('Sprint-Ansicht', () => {
  it('erscheint beim Sprint, Start läuft, danach Pause und Auto-Weiter in den nächsten Sprint', () => {
    render([sprint()])
    expect(view()).toBeTruthy()
    expect(view().querySelector('.sv-big').textContent).toBe('15,0')
    act(() => btn('Start').click())
    expect(useUI.getState().work).not.toBeNull()
    expect(btn('Stopp')).toBeTruthy()
    act(() => { vi.advanceTimersByTime(16_000) })
    expect(done()).toEqual([true, false, false])
    expect(useUI.getState().timer).not.toBeNull()
    expect(view().classList.contains('sv-rest')).toBe(true)
    act(() => { vi.advanceTimersByTime(28_000) })
    expect(view().classList.contains('sv-count')).toBe(true)
    act(() => { vi.advanceTimersByTime(3_000) })
    // Pause vorbei: der nächste Sprint läuft von selbst
    expect(useUI.getState().work?.owner).toEqual(expect.objectContaining({ idx: 0, i: 1 }))
  })

  it('Auto-Weiter aus: nach der Pause wartet die Ansicht auf Start', () => {
    render([sprint()])
    act(() => btn('Auto-Weiter an').click())
    act(() => btn('Start').click())
    act(() => { vi.advanceTimersByTime(16_000 + 31_000) })
    expect(useUI.getState().work).toBeNull()
    expect(btn('Start')).toBeTruthy()
    act(() => btn('Start').click())
    expect(useUI.getState().work?.owner).toEqual(expect.objectContaining({ i: 1 }))
  })

  it('Stopp loggt die gelaufene Zeit, Liste schließt die Ansicht', () => {
    render([sprint()])
    act(() => btn('Start').click())
    act(() => { vi.advanceTimersByTime(12_000) })
    act(() => btn('Stopp').click())
    expect(done()).toEqual([true, false, false])
    expect(useStore.getState().S.active.entries[0].sets[0].sec).toBe(12)
    act(() => btn('Liste').click())
    expect(view()).toBeNull()
  })

  it('andere Übungen bekommen keine Sprint-Ansicht', () => {
    render([{ id: '1001', target: { mode: 'time', sets: 1, sec: 30 }, sets: [{ sec: 30, w: 0, done: false }] }])
    expect(view()).toBeNull()
  })
})

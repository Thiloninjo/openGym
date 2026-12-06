import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { MOBILE } from './lib/mobile.js'
import { useStore } from './store/useStore.js'
import { startMediaSync } from './lib/media-sync.js'
import { useUI } from './store/useUI.js'
import { startLiveMirror } from './lib/live-mirror.js'
import { startNativeKeyboard } from './lib/native-keyboard.js'
import './index.css'
// Thilos Fork: mehr Bewegung (thilo-motion.css)
import './thilo-motion.css'
// Thilos Fork: Powerfit-Look (thilo/docs/2026-11-09-powerfit-design.md)
import './thilo-theme.css'
// Thilos Fork: eigene Progressionsregeln (lib/thilo-rules.js)
import { setThiloRules } from './lib/thilo-rules.js'
// Thilos Fork: Haptik bei jedem Tap (lib/thilo-haptics.js)
import { installHaptics } from './lib/thilo-haptics.js'

setThiloRules(true)
installHaptics()

// App.jsx restores per-route scroll itself; the browser's own attempt races it.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'

createRoot(document.getElementById('root')).render(
  <StrictMode><App /></StrictMode>
)

// The photos and videos of custom exercises, in every build (the phone and the demo included):
// uploads of what the server lacks, the local clean-up, and the plan's files kept offline.
startMediaSync(useStore)

// Thilos Fork: das laufende Training gespiegelt auf den Server, Live-Aufträge von Coach und Claude
// zurück (lib/live-mirror.js, thilo/docs/2026-12-06-live-session.md). Nur angemeldet mit Server.
startLiveMirror(useStore, useUI).catch(() => {})

// Android 15 does not resize the page for the soft keyboard; the app says how much it covers and
// this keeps the focused field above it. Idle everywhere else.
startNativeKeyboard()

// Not in the mobile build: the native shell already serves everything from disk.
if (!MOBILE && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {})
  // The plan's exercise media, kept by the worker for a workout opened without a network (#281).
  // It only fetches ahead while the page runs as the installed app; a tab keeps what it has shown.
  import('./lib/media-prefetch.js').then(m => m.startMediaPrefetch(useStore)).catch(() => {})
}

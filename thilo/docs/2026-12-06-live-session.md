# Live-Session auf dem Server (Thilos Fork)

**Stand:** 06.12.2026. Anlass: Thilo will, dass Coach und Claude Code ein laufendes Training jederzeit
live sehen und ändern können („wir machen jetzt das“, auch mit Foto einer Maschine).

## Prinzip

- Die App bleibt beim laufenden Training führend (`S.active` auf dem Gerät) und läuft bei Netzlücken weiter.
- Sie **spiegelt** jede Änderung am laufenden Training auf den Server (`PUT /api/live`, ~1 s gebündelt).
  Der Server legt den Spiegel in einer eigenen Datei ab (`DATA/live-<uid>.json`), nicht im State.
  Der Sync-Stack für gespeicherte Daten bleibt unberührt.
- Coach und Claude Code lesen den Spiegel (`GET /api/thilo/coach/live`) und legen **Live-Aufträge** in eine
  Warteschlange (`POST /api/thilo/coach/live`). Die App holt offene Aufträge mit jeder Antwort ab, wendet
  sie an und bestätigt sie über den Spiegel (`active.liveDone`). Bestätigte Aufträge räumt der Server weg.
- Während ein Training läuft, gleicht die App alle 5 s ab, außerdem sofort beim Öffnen.
- Der alte Kanal `coachLive` (Op `live-swap` im Coach-Hook) bleibt für ältere App-Builds bestehen.

## Routen

### App (angemeldet, Bearer oder Cookie)

- `PUT /api/live`, Body `{active: <S.active> | null, timer?: {end?: ms, forIdx?: n} | null}`
  → `200 {ok: true, ops: [<offene Aufträge>]}`.
  - `active: null` heißt: kein laufendes Training (beendet oder verworfen). Der Server verwirft dann alle
    offenen Aufträge.
  - Aufträge, deren `oid` in `active.liveDone` steht, räumt der Server weg.
- `GET /api/live` → `200 {ops: [...], at}`, nur Abholen ohne Spiegeln.
- Nicht angemeldet → 401. Gast/Lokal-Modus: die App ruft nichts auf.

### Coach-Hook (nur lokal, `?key=<COACH_HOOK_KEY>`, nginx sperrt `/api/thilo/`)

- `GET /api/thilo/coach/live` → `200 {live, at, ageSec, summary, active, timer, pending}`.
  `live` ist false ohne Spiegel oder mit `active: null`. `summary` ist ein lesbarer Text (deutsche Namen,
  erledigte und offene Sätze, aktuelle Übung, Pause, Notiz).
- `POST /api/thilo/coach/live`, Body `{ops: [...], by?: 'Coach' | 'Claude'}` → `200 {ok, oids, pending}`
  oder `400 {error}`. Alles oder nichts, höchstens 20 ops. Ohne laufendes Training (kein Spiegel oder
  `active: null`) → `409`.

- `POST /api/thilo/coach/live/save`, Body `{source?: 'auto' | 'last' | 'active'}` → `200 {ok, rev, source, workoutId, …}`.
  Speichert ein verworfenes oder verlorenes Training aus dem Spiegel nachträglich als Training (Anforderung
  „ein abgebrochenes Training lässt sich nachträglich noch speichern“). `last` ist der letzte Spiegel vor
  `active: null`, `active` der laufende Spiegel (App abgestürzt), `auto` nimmt `last`, sonst `active`.
  Aufbau wie `buildCompletedWorkout` (ohne PRs), Ende am letzten erledigten Satz, dieselbe ID wie in der App.
  Schon gespeichert (gleiche ID oder Startzeit) → 409; kein Spiegel → 404.

## Auftrag (Element von `ops`)

Jeder Auftrag hat vom Server `oid` (eindeutig), `ts` (ms) und `by` ('Coach' | 'Claude'). Felder je `op`:

| `op` | Felder | Wirkung in der App |
|---|---|---|
| `swap` | `exId`, `newExId`, `cfg?`, `note?` | Wie `live-swap`: erster nicht ganz erledigter Eintrag mit `exId` wird getauscht. |
| `add` | `exId`, `cfg?`, `pos?`, `now?` | Neue Übung ins Training. `pos`: `'next'` (Standard, direkt nach der aktuellen Übung `a.cur`), `'end'` oder Zahl (1-basiert). `now: true` wählt sie als aktuelle Übung. Aufbau wie „Übung hinzufügen“ in der App (Verlauf, Progression), `cfg` darüber. Nur `sec` ohne `reps` → gehaltene Übung (Plank 10 min = `{sets:1, sec:600}`), nur `reps` bei sonst gehaltener Übung → Wdh.; ab App-Build 14. |
| `update` | `exId`, `cfg` | Erster nicht ganz erledigter Eintrag: Ziel ändern; offene Arbeitssätze bekommen Gewicht/Wdh./Sekunden aus `cfg`; `sets` fügt offene Sätze hinzu oder nimmt offene Sätze hinten weg (erledigte nie). |
| `set` | `exId`, `n`, `w?`, `r?`, `sec?`, `min?`, `done?`, `entry?` | Satz `n` (1-basiert in `sets`) des Eintrags ändern; `n = Anzahl + 1` hängt einen Satz an. `entry` (1-basiert) wählt bei mehrfach vorkommender Übung das Vorkommen, sonst das erste. |
| `remove` | `exId` | Erster nicht ganz erledigter Eintrag: ohne erledigte Sätze ganz weg, sonst nur seine offenen Sätze. |
| `move` | `exId`, `pos` | Erster nicht ganz erledigter Eintrag an Position `pos` (1-basiert). |
| `superset` | `exIds` (2–4) | Diese Einträge (je erster nicht ganz erledigter) als Supersatz gruppieren, wie die Gruppierung in der App. |
| `note` | `text` | Notiz des Trainings setzen (ersetzt). |

`cfg`: `sets` (1–20), `reps` (1–100), `repsMin` (1–100, < reps), `weight` (0–1000), `sec` (1–3600),
`min` (1–600), `speed` (0–50); `null` bei `repsMin`/`weight` entfernt.

- Ein Auftrag, der nicht passt (Übung nicht im Training, Satz fehlt), wird trotzdem als erledigt
  bestätigt und als Hinweis gezeigt („Coach: Seitheben nicht im Training gefunden“).
- Aufträge, die älter als der Start des Trainings sind, verfallen (bestätigt, ohne Wirkung).
- Hinweis als Toast, Präfix aus `by`.

## Clients

- Coach-Messenger (`H:\Projects\coach`): Werkzeuge `opengym_live` (lesen) und `opengym_live_ops`.
- Claude Code (Private Workspace): `.agents/skills/gym-live/gym-live.mjs` per SSH auf den Hook.

# Sprint-Ansicht (25.11.2026)

Wunsch von Thilo aus dem EOD am 18.11.2026: Die Sprints sollen sich wie eine Stoppuhr bedienen lassen. Dazu ein großer Start-Knopf und eine große Restzeit, die man im Lauf lesen kann.

## Verhalten

- Die Ansicht erscheint im laufenden Training als Vollbild, sobald die aktuelle Übung der Sprint ist
  (#5216 als Zeit-Satz). Das gilt nur in Thilos Fork (`thiloRules()`), nicht beim Bearbeiten und nicht beim Nachtragen.
- Oben stehen „Liste“ (zurück zur normalen Ansicht, über den Knopf „Sprint-Ansicht“ wieder auf) und der Schalter
  „Auto-Weiter an/aus“ (Standard an, je Gerät in `localStorage` `thilo.sprintAuto`).
- Punkte zeigen die Sprints: erledigt, aktuell, offen.
- Die große Zahl zeigt:
  - im Sprint die Restzeit in Zehnteln, etwa `14,3`;
  - in der Pause `m:ss`;
  - im Leerlauf die geplanten Sekunden.
- Die Knöpfe:
  - Start (grün) startet den nächsten offenen Satz über den normalen Zeit-Satz (`startTimed`).
  - Stopp (rot) heißt vorzeitig fertig: Die gelaufene Zeit wird geloggt.
  - Abbruch verwirft den laufenden Sprint.
  - In der Pause gibt es zusätzlich +15 s.
- Läuft ein Sprint ab, tönt der normale Ton. Der Satz wird abgehakt und die normale Satzpause startet.
- Auto-Weiter:
  - In den letzten 3 s der Pause steht groß 3-2-1. Die Pause piept dabei schon, dazu kommt ein kurzer Impuls.
  - Am Pausenende startet der nächste Sprint.
  - Das gilt nur, wenn die Pause bei offener Ansicht endet. Ist sie bei gesperrtem Handy abgelaufen, startet nichts von selbst.

## Dateien

`frontend/src/views/SprintView.jsx`, `SprintView.css`, `SprintView.test.jsx`, Einbau in `Workout.jsx` (ActiveWorkout).

## Offen

- km/h je Sprint mit Vergleich zur letzten Runde. Die Quelle ist offen; GPS ist bei 20 s ungenau.
- Das Bauch-Video soll sich als eigener Punkt abhaken lassen.

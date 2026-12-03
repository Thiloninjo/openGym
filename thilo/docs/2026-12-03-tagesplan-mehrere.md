# Tagesänderung mit mehreren Routinen

**Stand:** 03.12.2026.

## Anlass

Thilo hat das Bauch-Video am Mo 30.11. ausgelassen und will es am Fr 04.12. nachholen. Am Freitag steht
Beine B. Seit 02.12.2026 ist jede Routine eines Tages ein eigenes Training
(`2026-12-02-getrennte-trainings.md`). Eine Tagesänderung (`S.dayPlan[iso]`) konnte aber nur eine Routine
halten, also hätte „Bauch zu Hause“ am Freitag Beine B verdrängt.

## Regel

`S.dayPlan[iso]` ist eine Routine-ID, `"rest"` oder neu eine **Liste von Routine-IDs**. Eine Liste ist der
ganze Plan des Tages statt des Wochenplans, in dieser Reihenfolge. Unbekannte und doppelte IDs fallen weg.
Bleibt keine übrig, gilt der Tag als ohne Änderung, wie eine einzelne Änderung auf eine gelöschte Routine.

Gesetzt wird die Liste nur von außen über den Coach-Hook. Der Tages-Sheet der App bleibt bei einer Auswahl.
Wählt man dort etwas, ersetzt das die Liste.

## Wo

- `api/queue.js`: `dayListOf`, genutzt von `effectiveRoutineIds` (Todoist) und `effectiveRoutineId` (Erinnerung).
- `frontend/src/lib/history.js`: `dayListOf` in `effectiveRoutineIds` (Startseite, Start-Auswahl, Nachtragen,
  Kalender, Wochenring).
- `api/thilo-coach.js`: `set-day` nimmt `routineIds` (2–5 Routinen) statt `routineId`.
- `api/thilo-zielbild.js`: gibt Listen in `dayPlan` weiter. Gegenstück im Zielbild: `server/src/training.ts`
  `plannedOn`.

## Verträglichkeit

- Sync: `dayPlan` wird schon pro Tag gestempelt und tief verglichen (wie `week`), Listen gehen durch.
- Ältere App-Builds (bis Build 11) kennen keine Listen. Sie zeigen für den Tag den Wochenplan; die
  zusätzliche Routine lässt sich dort über die Routinenliste starten.
- Coach-Woche (`S.queue`): eine Liste ist nie ein Pin (`pinState` → null).

## Aufruf

```json
{ "ops": [{ "op": "set-day", "date": "2026-12-04", "routineIds": ["<Beine B>", "<Bauch zu Hause>"] }] }
```

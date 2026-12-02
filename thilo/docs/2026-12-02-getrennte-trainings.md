# Getrennte Trainings je Routine (02.12.2026)

Wunsch von Thilo: Das Bauch-Workout ist immer ein eigenes Training und nie mit den Sprints in einer
Sitzung. Stehen zwei Routinen an einem Tag, sind das zwei Trainings; man startet jeweils eins nach Wahl.

## Regel

In Thilos Fork (`thiloRules()`) wird ein Tag mit mehreren Routinen nie mehr als kombinierte Sitzung
gestartet. Das gilt für jede Kombination, nicht nur für Sprints + Bauch zu Hause. Der Wochenplan selbst
bleibt unverändert: ein Tag trägt weiter mehrere Routinen.

## Verhalten

- Startseite (`views/ThiloHome.jsx`): Unter „Heutiges Training“ steht je Routine eine eigene Karte. Ein Tap
  startet nur diese Routine. Erledigte Routinen zeigen „Fertig · Dauer“, die anderen bleiben offen. Die
  Headline nennt die offenen Routinen („Bereit für Sprints · Bauch zu Hause“). Sie zeigt „Heute erledigt“
  erst, wenn alle Routinen des Tages erledigt sind. Läuft ein Training, steht nur dessen Karte da.
- Start-Knopf in der Tab-Leiste (`components/TabBar.jsx`): Bei mehreren Routinen am Tag öffnet er die Auswahl
  statt einer kombinierten Sitzung. Bei genau einer Routine startet er sie wie bisher.
- Auswahl „Training starten“ (`views/Workout.jsx`, `StartChooser`): In der Karte „Heutiger Plan“ hat jede
  Routine einen eigenen Start-Knopf.
- Tagesblatt (`sheets.jsx`, `DayOverride`): Für einen verpassten Tag gibt es je Routine einen eigenen
  Knopf zum Nachtragen („Sprints eintragen“).
- Wochenring (`lib/queue.js`, `weekTally`): Geplant zählt jede Routine einzeln, nicht nur der Tag. Sonst
  stünde nach Sprints und Bauch an einem Tag „2 / 1“.

Unverändert: Todoist und Zielbild rechnen schon je Routine (`routineIds` des Trainings). Eine bewusst
zusammengelegte Sitzung über „Routine zur Sitzung hinzufügen“ im laufenden Training ist weiter möglich.

## Tests

Neue Fälle in `ThiloHome.test.jsx`, `TabBar.test.jsx` und `queue.test.js`. Volle Frontend-Suite grün,
außer dem bekannten `check-mobile-bundle.test.mjs`. Neuer Text `Log {0}` (de: „{0} eintragen“), in den
anderen Sprachen vorerst englisch.

## Ausrollen

Nur Frontend, also neuer App-Build nötig. Der Server ist nicht betroffen.

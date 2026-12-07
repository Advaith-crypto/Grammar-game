// Spaced-repetition maths shared by the store and the UI.
// Leitner boxes: correct answers move one box up, a miss returns the item
// to box 0 and it comes back tomorrow. Deliberately simpler than SM-2.

export const INTERVALS = [0, 1, 3, 7, 16, 35];
export const MAX_BOX = 5;

export function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  return todayISO(date);
}

export function newEntry(today = todayISO()) {
  return { box: 0, due: today, seen: 0, correct: 0, last: today };
}

export function nextEntry(entry, correct, today = todayISO()) {
  const base = entry ?? newEntry(today);
  const box = correct ? Math.min(MAX_BOX, base.box + 1) : 0;
  const wait = box === 0 ? 1 : INTERVALS[box];
  return {
    box,
    due: addDays(today, wait),
    seen: base.seen + 1,
    correct: base.correct + (correct ? 1 : 0),
    last: today,
  };
}

export function isDue(entry, today = todayISO()) {
  return Boolean(entry) && entry.due <= today;
}

export function boxPercent(box) {
  return Math.round((box / MAX_BOX) * 100);
}

// mastery = mean box of every item in scope, so unseen items pull the ring
// down. Callers show "seen / total" next to it so this is never mistaken for
// accuracy.
export function masteryOf(ids, entries) {
  if (!ids.length) return { pct: 0, seen: 0, total: 0, correct: 0, answered: 0 };
  let boxSum = 0;
  let seen = 0;
  let correct = 0;
  let answered = 0;
  for (const id of ids) {
    const e = entries[id];
    if (!e) continue;
    seen += 1;
    boxSum += e.box;
    correct += e.correct;
    answered += e.seen;
  }
  return {
    pct: Math.round((boxSum / (ids.length * MAX_BOX)) * 100),
    seen,
    total: ids.length,
    correct,
    answered,
    accuracy: answered ? Math.round((correct / answered) * 100) : null,
  };
}

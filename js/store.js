// Persistent learner state. One learner, one device, localStorage only.
import { nextEntry, todayISO, addDays } from "./srs.js";

const KEY = "gq-progress-v1";
const SCHEMA = 1;

function blank() {
  return {
    schema: SCHEMA,
    items: {},
    days: {},
    streak: { count: 0, lastDay: null },
    boss: {},
    xp: 0,
    lastUnit: null,
    installDismissed: false,
  };
}

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const data = JSON.parse(raw);
    if (!data || data.schema !== SCHEMA || typeof data.items !== "object") {
      return blank();
    }
    return { ...blank(), ...data };
  } catch {
    return blank();
  }
}

export const state = read();

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage can be full or blocked (private mode). The session still works.
  }
}

export function reset() {
  const fresh = blank();
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, fresh);
  save();
}

export function getEntry(id) {
  return state.items[id] ?? null;
}

export function record(itemId, correct) {
  const today = todayISO();
  state.items[itemId] = nextEntry(state.items[itemId], correct, today);

  const day = state.days[today] ?? { answered: 0, correct: 0 };
  day.answered += 1;
  if (correct) day.correct += 1;
  state.days[today] = day;

  if (state.streak.lastDay !== today) {
    state.streak.count =
      state.streak.lastDay === addDays(today, -1) ? state.streak.count + 1 : 1;
    state.streak.lastDay = today;
  }

  if (correct) state.xp += 10;
  save();
}

export function recordBoss(unitId, score, total) {
  const prev = state.boss[unitId] ?? { best: 0, attempts: 0, last: null };
  state.boss[unitId] = {
    best: Math.max(prev.best, score),
    attempts: prev.attempts + 1,
    last: todayISO(),
    total,
  };
  save();
}

export function setLastUnit(unitId) {
  state.lastUnit = unitId;
  save();
}

export function dismissInstall() {
  state.installDismissed = true;
  save();
}

export function streakCount() {
  const today = todayISO();
  if (state.streak.lastDay === today) return state.streak.count;
  if (state.streak.lastDay === addDays(today, -1)) return state.streak.count;
  return 0;
}

export function totals() {
  const days = Object.values(state.days);
  const answered = days.reduce((a, d) => a + d.answered, 0);
  const correct = days.reduce((a, d) => a + d.correct, 0);
  return {
    answered,
    correct,
    accuracy: answered ? Math.round((correct / answered) * 100) : 0,
    xp: state.xp,
  };
}

export function dueItems(items, today = todayISO()) {
  return items.filter((item) => {
    const entry = state.items[item.id];
    return entry && entry.due <= today;
  });
}

export function exportJSON() {
  return JSON.stringify(
    { app: "grammar-quest", exportedAt: new Date().toISOString(), progress: state },
    null,
    2,
  );
}

export function importJSON(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file is not valid JSON." };
  }
  const incoming = parsed?.progress ?? parsed;
  if (!incoming || incoming.schema !== SCHEMA || typeof incoming.items !== "object") {
    return { ok: false, error: "That does not look like a Grammar Quest progress file." };
  }
  const clean = { ...blank(), ...incoming };
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, clean);
  save();
  return { ok: true };
}

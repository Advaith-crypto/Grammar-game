// Grammar Quest — hash-routed single-player quiz app.
import { state, record, recordBoss, setLastUnit, dismissInstall, reset, streakCount, totals, dueItems, exportJSON, importJSON } from "./store.js";
import { masteryOf, isDue, todayISO } from "./srs.js";
import { renderQuiz, correctSentence } from "./quiz.js";
import { escapeHTML as esc, shuffle, fmtDuration, toast, setStreak } from "./ui.js";

let bank = null;
let itemById = new Map();
let itemsByTopic = new Map();
let lessonByTopic = new Map();
let session = null;
let lastWrongItems = [];
let deferredPrompt = null;
let updateRequested = false;
let lastPath = "";

const app = document.getElementById("app");

/* ---------------- boot ---------------- */

async function boot() {
  bindInstallPrompt();
  registerServiceWorker();
  try {
    const response = await fetch("./data/bank.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    bank = await response.json();
  } catch (error) {
    app.innerHTML = `
      <div class="empty">
        <div class="glyph">!</div>
        <h2>Could not load the question bank</h2>
        <p>${esc(location.protocol === "file:" ? "Open the app through the local server: run npm run serve, then visit http://localhost:4173." : String(error.message || error))}</p>
      </div>`;
    return;
  }
  indexBank();
  window.addEventListener("hashchange", render);
  document.addEventListener("click", handleActionClick);
  const importInput = document.getElementById("importFile");
  importInput?.addEventListener("change", handleImport);
  render();
}

function indexBank() {
  itemById = new Map(bank.items.map((item) => [item.id, item]));
  itemsByTopic = new Map();
  for (const item of bank.items) {
    if (!itemsByTopic.has(item.topic)) itemsByTopic.set(item.topic, []);
    itemsByTopic.get(item.topic).push(item);
  }
  lessonByTopic = new Map((bank.lessons ?? []).map((lesson) => [lesson.id, lesson]));
}

/* ---------------- routing ---------------- */

function parseRoute() {
  const raw = (location.hash || "#/map").slice(1);
  const [path, query = ""] = raw.split("?");
  return {
    path,
    segments: path.split("/").filter(Boolean),
    params: new URLSearchParams(query),
  };
}

function render() {
  if (!bank) return;
  const route = parseRoute();
  const tab = activeTab(route);
  document.querySelectorAll(".tabbar a").forEach((link) => {
    link.classList.toggle("active", link.dataset.tab === tab);
  });
  setStreak(streakCount());
  updateDueBadge();

  if (route.path !== lastPath) {
    window.scrollTo({ top: 0, behavior: "instant" });
    lastPath = route.path;
  }

  const [first, second] = route.segments;
  if (first === "unit" && second) return renderUnit(second);
  if (first === "lab") return renderLab();
  if (first === "lesson" && second) return renderLesson(second);
  if (first === "practice") return renderPractice(route.params);
  if (first === "review") return renderReview();
  if (first === "stats") return renderStats();
  if (first === "boss" && second) return renderBoss(second);
  if (first === "session") return renderSession();
  return renderMap();
}

function activeTab(route) {
  const [first] = route.segments;
  if (first === "review") return "review";
  if (first === "stats") return "stats";
  if (first === "practice" || first === "session") {
    return session?.mode === "boss" ? "map" : "practice";
  }
  return "map";
}

function updateDueBadge() {
  const badge = document.getElementById("dueBadge");
  if (!badge) return;
  const count = dueItems(bank.items).length;
  badge.hidden = count === 0;
  badge.textContent = count > 99 ? "99+" : String(count);
}

/* ---------------- domain helpers ---------------- */

const topicById = (id) => bank.topics.find((topic) => topic.id === id);
const unitById = (id) => bank.units.find((unit) => unit.id === id);
const topicTitle = (id) => topicById(id)?.title ?? id;
const strandOf = (id) => topicById(id)?.strand ?? "Other";

function unitTopicIds(unit) {
  return [...new Set(unit.chapters.flatMap((chapter) => chapter.topics))];
}

function unitItems(unit) {
  const ids = new Set(unitTopicIds(unit));
  return bank.items.filter((item) => ids.has(item.topic));
}

function topicStats(topicId) {
  const items = itemsByTopic.get(topicId) ?? [];
  return masteryOf(items.map((item) => item.id), state.items);
}

function unitStats(unit) {
  const topics = unitTopicIds(unit);
  const stats = topics.map(topicStats);
  const seen = stats.reduce((sum, s) => sum + s.seen, 0);
  const total = stats.reduce((sum, s) => sum + s.total, 0);
  const pct = stats.length
    ? Math.round(stats.reduce((sum, s) => sum + s.pct, 0) / stats.length)
    : 0;
  const started = stats.filter((s) => s.seen > 0).length;
  return { pct, seen, total, started, topics: topics.length };
}

function allStats() {
  const stats = bank.items.map((item) => state.items[item.id]).filter(Boolean);
  const seen = stats.length;
  const total = bank.items.length;
  const accuracy = stats.length
    ? Math.round(
        (stats.reduce((sum, entry) => sum + entry.correct, 0) /
          stats.reduce((sum, entry) => sum + entry.seen, 0)) *
          100,
      )
    : 0;
  return { seen, total, accuracy, pct: Math.round((seen / total) * 100) };
}

function weakTopics(limit = 5) {
  return bank.topics
    .map((topic) => ({ topic, stats: topicStats(topic.id) }))
    .filter(({ stats }) => stats.seen >= 3 && stats.accuracy !== null && stats.accuracy < 70)
    .sort((a, b) => a.stats.accuracy - b.stats.accuracy)
    .slice(0, limit);
}

function ring(pct, size = "", tone = "") {
  return `<div class="ring ${size} ${tone}" style="--p:${Math.max(0, Math.min(100, pct))}%"><span>${pct}%</span></div>`;
}

function topicRow(topicId) {
  const stats = topicStats(topicId);
  return `
    <a class="list-row" href="#/lesson/${encodeURIComponent(topicId)}">
      <div class="grow">
        <div class="list-title">${esc(topicTitle(topicId))}</div>
        <div class="list-sub">${stats.seen}/${stats.total} items · ${stats.pct}% mastery${stats.accuracy === null ? "" : ` · ${stats.accuracy}% accuracy`}</div>
        <div class="bar" style="margin-top:6px"><i style="width:${stats.pct}%"></i></div>
      </div>
      <span class="pill">Study</span>
    </a>`;
}

/* ---------------- screens ---------------- */

function renderMap() {
  const stats = allStats();
  const lastUnit = state.lastUnit ? unitById(state.lastUnit) : null;
  const due = dueItems(bank.items).length;
  const installable = !isStandalone() && !state.installDismissed;

  app.innerHTML = `
    <div class="stack">
      <section class="card card-hero">
        <div class="eyebrow">Kerala SSLC · English grammar</div>
        <h1>Master the whole<br>grammar map.</h1>
        <p style="margin-top:8px">${bank.units.length} units · ${bank.chaptersTotal ?? 15} chapters · ${bank.topics.length} topics. Practise offline, on your phone.</p>
        <div class="chips" style="margin-top:14px">
          <span class="pill" style="border-color:rgb(255 255 255 / 18%);color:#eaf4ef">${stats.seen}/${stats.total} items seen</span>
          <span class="pill" style="border-color:rgb(255 255 255 / 18%);color:#eaf4ef">${stats.accuracy}% accuracy</span>
        </div>
      </section>

      ${installable ? installBanner() : ""}

      ${lastUnit ? `
        <a class="card unit-card" href="#/unit/${lastUnit.id}">
          ${ring(unitStats(lastUnit).pct)}
          <div class="grow">
            <div class="eyebrow">Continue</div>
            <div class="unit-title">Unit ${lastUnit.order} · ${esc(lastUnit.title)}</div>
            <div class="unit-meta">${unitStats(lastUnit).seen}/${unitStats(lastUnit).total} items seen</div>
          </div>
          <span class="chev" aria-hidden="true">›</span>
        </a>` : ""}

      ${due > 0 ? `
        <a class="install" href="#/review" style="text-decoration:none">
          <span class="pill coral">${due} due</span>
          <span class="grow">Review the questions you missed.</span>
          <span class="chev" aria-hidden="true">›</span>
        </a>` : ""}

      <div class="section-head">
        <h2>Your map</h2>
        <a href="#/lab">Grammar Lab</a>
      </div>

      <div class="stack">
        ${bank.units.map((unit) => {
          const s = unitStats(unit);
          return `
            <a class="unit-card" href="#/unit/${unit.id}">
              ${ring(s.pct)}
              <div class="grow">
                <div class="unit-title">Unit ${unit.order} · ${esc(unit.title)}</div>
                <div class="unit-meta">${s.seen}/${s.total} items · ${s.started}/${s.topics} topics started</div>
                <div class="bar" style="margin-top:8px"><i style="width:${s.pct}%"></i></div>
              </div>
              <span class="chev" aria-hidden="true">›</span>
            </a>`;
        }).join("")}
      </div>

      <a class="card list-row" href="#/lab" style="text-decoration:none">
        <div class="unit-num">24</div>
        <div class="grow">
          <div class="list-title">Grammar Lab</div>
          <div class="list-sub">Study the basics for all 24 topics, then practise.</div>
        </div>
        <span class="chev" aria-hidden="true">›</span>
      </a>

      <p class="tiny" style="text-align:center;margin:8px 0 2px">${bank.items.length} original questions · reviewed for SSLC patterns</p>
    </div>`;
}

function installBanner() {
  return `
    <div class="install">
      <span class="pill gold">Install</span>
      <span class="grow">Add Grammar Quest to your home screen so it opens offline.</span>
      <button class="btn btn-sm" data-action="install">Add</button>
      <button class="btn btn-sm btn-ghost" data-action="dismiss-install" aria-label="Dismiss install hint">×</button>
    </div>`;
}

function renderUnit(unitId) {
  const unit = unitById(unitId);
  if (!unit) return renderMap();
  setLastUnit(unit.id);
  const s = unitStats(unit);
  const topics = unitTopicIds(unit);
  const unlocked = topics.every((id) => topicStats(id).seen > 0);
  const boss = state.boss[unit.id];

  app.innerHTML = `
    <div class="stack">
      <section class="card">
        <div class="row">
          ${ring(s.pct, "lg")}
          <div class="grow">
            <div class="eyebrow">Unit ${unit.order}</div>
            <h1>${esc(unit.title)}</h1>
            <p class="muted" style="margin-top:4px">${s.seen}/${s.total} items seen · ${s.started}/${s.topics} topics started</p>
          </div>
        </div>
      </section>

      <div class="section-head"><h2>Chapters</h2><span class="tiny">${unit.chapters.length} chapters</span></div>

      <div class="stack">
        ${unit.chapters.map((chapter, index) => `
          <section class="card">
            <div class="tiny">Chapter ${index + 1}${chapter.genre ? ` · ${esc(chapter.genre)}` : ""}</div>
            <h3 style="margin-top:2px">${esc(chapter.title)}</h3>
            ${chapter.author ? `<div class="tiny" style="margin-top:2px">${esc(chapter.author)}</div>` : ""}
            <div class="chips" style="margin-top:10px">
              ${chapter.topics.map((topicId) => `<a class="chip green" href="#/lesson/${encodeURIComponent(topicId)}">${esc(topicTitle(topicId))}</a>`).join("")}
            </div>
          </section>`).join("")}
      </div>

      <div class="section-head"><h2>Topics</h2><a href="#/lab">All topics</a></div>
      <section class="card list">
        ${topics.map(topicRow).join("")}
      </section>

      <section class="card">
        <div class="row-between">
          <div>
            <div class="eyebrow">Unit boss</div>
            <h2 style="margin-top:2px">12 questions · 60s each</h2>
            <p class="tiny">${boss ? `Best: ${boss.best}/${boss.total} · ${boss.attempts} attempt${boss.attempts === 1 ? "" : "s"}` : "Unlocks when every topic in this unit is started."}</p>
          </div>
          ${ring(boss && boss.total ? Math.round((boss.best / boss.total) * 100) : 0, "", "gold")}
        </div>
        <div style="margin-top:12px">
          ${unlocked
            ? `<button class="btn btn-primary btn-block" data-action="start-boss" data-unit="${unit.id}">${boss ? "Try the boss again" : "Start the boss round"}</button>`
            : `<div class="empty" style="padding:18px"><p>${s.started} of ${s.topics} topics started. Answer one question in each topic above, then come back.</p></div>`}
        </div>
      </section>
    </div>`;
}

function renderLab() {
  const strands = [...new Set(bank.topics.map((topic) => topic.strand))];
  app.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div class="eyebrow">Grammar Lab</div>
        <h1>Every topic, one place.</h1>
        <p>Six strands, 24 topics. Tap a topic to study its basics and worked examples first. The ring fills as you practise.</p>
      </div>
      ${strands.map((strand) => {
        const topics = bank.topics.filter((topic) => topic.strand === strand);
        const seen = topics.reduce((sum, topic) => sum + topicStats(topic.id).seen, 0);
        const total = topics.reduce((sum, topic) => sum + topicStats(topic.id).total, 0);
        return `
          <section class="card">
            <div class="row-between">
              <h2>${esc(strand)}</h2>
              <span class="tiny">${seen}/${total} seen</span>
            </div>
            <div class="list" style="margin-top:6px">
              ${topics.map((topic) => topicRow(topic.id)).join("")}
            </div>
          </section>`;
      }).join("")}
    </div>`;
}

const EXAMPLE_LABELS = {
  mcq: "Fill the blank",
  transform: "Rewrite",
  dialogue: "Dialogue",
  jumbled: "Word order",
  edit: "Editing",
};

function renderLesson(topicId) {
  const topic = topicById(topicId);
  if (!topic) return renderLab();
  const lesson = lessonByTopic.get(topicId);
  const stats = topicStats(topicId);
  const examples = lessonExamples(topicId);
  const count = lesson?.points?.length ?? 0;
  const order = bank.topics.findIndex((entry) => entry.id === topicId);
  const nextTopic = order >= 0 ? bank.topics[(order + 1) % bank.topics.length] : null;

  app.innerHTML = `
    <div class="stack">
      <a class="back-link" href="#/lab">‹ Grammar Lab</a>

      <section class="card card-hero lesson-hero">
        <div class="eyebrow">${esc(topic.strand)}</div>
        <h1>${esc(topic.title)}</h1>
        <p>${count} rules to know before you practise. Read them once, then try the questions.</p>
        <div class="lesson-foot">
          ${ring(stats.pct)}
          <div class="grow">
            <div class="lesson-stat">${stats.seen}/${stats.total} items seen</div>
            <div class="lesson-stat">${stats.accuracy === null ? "No accuracy yet" : `${stats.accuracy}% accuracy`}</div>
          </div>
        </div>
      </section>

      <section class="card lesson-card">
        <div class="lesson-head">
          <h2>The basics</h2>
          <span class="pill">${count} rules</span>
        </div>
        <ol class="lesson-points">
          ${(lesson?.points ?? []).map((point) => `<li><span>${ruleMarkup(point)}</span></li>`).join("")}
        </ol>
      </section>

      ${examples.length ? `
        <section class="card lesson-card">
          <div class="lesson-head">
            <h2>Worked examples</h2>
            <span class="tiny">from this topic</span>
          </div>
          <div class="examples">
            ${examples.map((item, index) => exampleCard(item, index)).join("")}
          </div>
        </section>` : ""}

      <section class="card lesson-cta">
        <div class="eyebrow">Ready?</div>
        <h2 style="margin-top:2px">Practise ${esc(topic.title)}</h2>
        <p class="tiny" style="margin-top:4px">8 questions. Every miss shows the rule and the basics again.</p>
        <a class="btn btn-primary btn-block" style="margin-top:12px" href="#/practice?topic=${encodeURIComponent(topicId)}">Start practising</a>
      </section>

      ${nextTopic ? `
        <a class="next-topic" href="#/lesson/${encodeURIComponent(nextTopic.id)}">
          <span class="tiny">Next topic</span>
          <span class="next-title">${esc(nextTopic.title)} <span aria-hidden="true">›</span></span>
        </a>` : ""}

      <a class="btn btn-ghost btn-block" href="#/lab">All topics</a>
    </div>`;
}

function ruleMarkup(point) {
  const match = point.match(/^([^=]{3,90}?)(\s*=\s*)(.+)$/);
  if (!match) return esc(point);
  const head = match[1];
  const colon = head.lastIndexOf(":");
  if (colon > 0 && colon < 45) {
    const lead = head.slice(colon + 1).trim();
    return `${esc(head.slice(0, colon + 1))} <b>${esc(lead)}</b>${esc(match[2])}${esc(match[3])}`;
  }
  return `<b>${esc(head)}</b>${esc(match[2])}${esc(match[3])}`;
}

function lessonExamples(topicId) {
  const pool = itemsByTopic.get(topicId) ?? [];
  const withBlank = pool.filter((item) => item.type === "edit" || /_{2,}/.test(item.stem));
  const picks = [];
  for (const item of [...withBlank, ...pool]) {
    if (picks.includes(item)) continue;
    picks.push(item);
    if (picks.length === 2) break;
  }
  return picks;
}

function exampleCard(item, index) {
  const answer = item.options[item.answer];
  let body = "";

  if (item.type === "edit") {
    body = `
      <div class="ex-line bad"><span class="worked-mark">✗</span><p>${esc(item.passage)}</p></div>
      <div class="ex-line good"><span class="worked-mark">✓</span><p>${esc(correctSentence(item.passage, item.errorWord, answer))}</p></div>`;
  } else if (/_{2,}/.test(item.stem)) {
    const parts = item.stem.split(/_{2,}/).map(esc);
    body = `<div class="ex-line good"><span class="worked-mark">✓</span><p>${parts.join(`<b>${esc(answer)}</b>`)}</p></div>`;
  } else {
    body = `
      <p class="ex-prompt">${esc(item.stem)}</p>
      <div class="ex-line good"><span class="worked-mark">✓</span><p>${esc(answer)}</p></div>`;
  }

  return `
    <article class="example">
      <div class="example-head">
        <span class="example-num">${index + 1}</span>
        <span class="example-kind">${EXAMPLE_LABELS[item.type] ?? "Example"}</span>
      </div>
      ${body}
      <p class="example-why">${esc(item.explanation)}</p>
    </article>`;
}

function renderPractice(params) {
  const topicId = params.get("topic");
  const unitId = params.get("unit");

  if (topicId && topicById(topicId)) {
    startPractice({ topics: [topicId], title: topicTitle(topicId), back: "#/practice" });
    return;
  }
  if (unitId && unitById(unitId)) {
    const unit = unitById(unitId);
    startPractice({ topics: unitTopicIds(unit), title: `Unit ${unit.order} practice`, back: `#/unit/${unit.id}`, unitId: unit.id });
    return;
  }

  const due = dueItems(bank.items).length;
  const weak = weakTopics();
  const stats = allStats();

  app.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div class="eyebrow">Practice</div>
        <h1>What should we work on?</h1>
        <p>${stats.seen === 0 ? "Start a mixed session. The app will learn what needs revisiting as you answer." : `${stats.seen} of ${bank.items.length} questions seen so far.`}</p>
      </div>

      <section class="card card-hero">
        <div class="eyebrow">Mixed session</div>
        <h2 style="margin-top:3px">8 questions across the map</h2>
        <p style="margin-top:6px">Due reviews first, then weak spots, then something new. 60 seconds a question.</p>
        <button class="btn btn-block" style="margin-top:14px;background:#fff;color:var(--green-deep);border-color:#fff" data-action="start-mixed">Start practising</button>
      </section>

      ${due > 0 ? `
        <button class="card list-row" style="width:100%;text-align:left;font:inherit" data-action="start-review">
          <span class="unit-num" style="background:var(--coral-soft);color:var(--coral)">${due}</span>
          <div class="grow">
            <div class="list-title">Review due</div>
            <div class="list-sub">Questions you missed, back for another go.</div>
          </div>
          <span class="chev" aria-hidden="true">›</span>
        </button>` : ""}

      <div class="section-head"><h2>Weak spots</h2><span class="tiny">accuracy under 70%</span></div>
      ${weak.length ? `
        <section class="card list">
          ${weak.map(({ topic, stats: s }) => `
            <a class="list-row" href="#/practice?topic=${encodeURIComponent(topic.id)}">
              <div class="grow">
                <div class="list-title">${esc(topic.title)}</div>
                <div class="list-sub">${s.accuracy}% accuracy · ${s.seen}/${s.total} seen</div>
              </div>
              <span class="pill coral">Practise</span>
            </a>`).join("")}
        </section>` : `
        <div class="empty">
          <div class="glyph">◇</div>
          <p>No weak spots yet. Answer a few questions and this list will fill in.</p>
        </div>`}

      <div class="section-head"><h2>Pick a topic</h2><a href="#/lab">Full lab</a></div>
      <section class="card list">
        ${bank.topics.slice(0, 8).map((topic) => topicRow(topic.id)).join("")}
      </section>
    </div>`;
}

function renderReview() {
  const due = dueItems(bank.items);
  const nextDue = bank.items
    .map((item) => state.items[item.id]?.due)
    .filter((dueDate) => dueDate && dueDate > todayISO())
    .sort()[0];

  app.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div class="eyebrow">Review</div>
        <h1>${due.length ? `${due.length} question${due.length === 1 ? "" : "s"} due` : "Nothing due right now."}</h1>
        <p>${due.length ? "These are the ones that slipped. A correct answer moves them further out." : nextDue ? `The next question comes back on ${esc(prettyDate(nextDue))}.` : "Miss a question in practice and it will appear here tomorrow."}</p>
      </div>

      ${due.length ? `
        <section class="card">
          <div class="row-between">
            <div>
              <div class="eyebrow">Review session</div>
              <h2 style="margin-top:2px">Up to 12 questions</h2>
            </div>
            ${ring(Math.min(100, due.length * 8), "", "coral")}
          </div>
          <button class="btn btn-primary btn-block" style="margin-top:14px" data-action="start-review">Start review</button>
        </section>
        <section class="card">
          <h3>Topics in the queue</h3>
          <div class="chips" style="margin-top:10px">
            ${[...new Set(due.map((item) => item.topic))].map((topicId) => `<span class="chip">${esc(topicTitle(topicId))}</span>`).join("")}
          </div>
        </section>` : `
        <div class="empty">
          <div class="glyph">✓</div>
          <h3>Queue clear</h3>
          <p>Keep a short practice streak going and the queue stays honest.</p>
          <a class="btn btn-primary" style="margin-top:14px" href="#/practice">Practise something</a>
        </div>`}
    </div>`;
}

function renderStats() {
  const stats = allStats();
  const totalsNow = totals();
  const strands = [...new Set(bank.topics.map((topic) => topic.strand))];

  app.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div class="eyebrow">Stats</div>
        <h1>Your progress.</h1>
        <p>Stored on this device only. Export a backup before changing phones.</p>
      </div>

      <div class="stat-grid">
        <div class="stat"><div class="n">${totalsNow.answered}</div><div class="l">Answered</div></div>
        <div class="stat"><div class="n">${stats.accuracy}%</div><div class="l">Accuracy</div></div>
        <div class="stat"><div class="n">${streakCount()}</div><div class="l">Streak</div></div>
      </div>
      <div class="stat-grid">
        <div class="stat"><div class="n">${stats.seen}/${stats.total}</div><div class="l">Items seen</div></div>
        <div class="stat"><div class="n">${totalsNow.xp}</div><div class="l">XP</div></div>
        <div class="stat"><div class="n">${stats.total ? Math.round((stats.seen / stats.total) * 100) : 0}%</div><div class="l">Coverage</div></div>
      </div>

      ${strands.map((strand) => {
        const topics = bank.topics.filter((topic) => topic.strand === strand);
        return `
          <section class="card">
            <div class="row-between"><h2>${esc(strand)}</h2><span class="tiny">${topics.length} topics</span></div>
            <div style="margin-top:4px">
              ${topics.map((topic) => {
                const s = topicStats(topic.id);
                return `
                  <div class="topic-line">
                    <span class="tl-name">${esc(topic.title)}</span>
                    <span class="tl-pct">${s.pct}%</span>
                    <div class="bar"><i style="width:${s.pct}%"></i></div>
                  </div>`;
              }).join("")}
            </div>
          </section>`;
      }).join("")}

      <section class="card">
        <h2>Backup</h2>
        <p class="tiny" style="margin-top:4px">Progress lives in this browser. Export it to move devices or keep a copy.</p>
        <div class="stack-sm" style="margin-top:12px">
          <button class="btn btn-block" data-action="export">Export progress</button>
          <button class="btn btn-block" data-action="import">Import progress</button>
          <button class="btn btn-block btn-ghost" style="color:var(--bad)" data-action="reset">Reset all progress</button>
        </div>
        <input id="importFile" type="file" accept="application/json,.json">
      </section>

      <details class="disclosure">
        <summary>Install on your phone</summary>
        <div class="body">
          <p><strong>Android Chrome:</strong> open the browser menu and choose "Add to Home screen" (or "Install app").</p>
          <p><strong>iPhone Safari:</strong> tap Share, then "Add to Home Screen". Open it once online so the questions cache for offline use.</p>
        </div>
      </details>

      <details class="disclosure">
        <summary>About the content</summary>
        <div class="body">
          <p>${bank.items.length} original questions covering ${bank.topics.length} grammar topics from the Kerala SSLC English syllabus. Every item has a reviewed answer and a one-line explanation.</p>
          <p>This is a practice aid, not an official SCERT or SSLC product.</p>
        </div>
      </details>

      <p class="tiny" style="text-align:center;margin-bottom:8px">Grammar Quest · works offline · no tracking</p>
    </div>`;
}

function renderBoss(unitId) {
  const unit = unitById(unitId);
  if (!unit) return renderMap();
  const topics = unitTopicIds(unit);
  const started = topics.filter((id) => topicStats(id).seen > 0).length;
  const unlocked = started === topics.length;
  const boss = state.boss[unit.id];

  app.innerHTML = `
    <div class="stack">
      <div class="page-head">
        <div class="eyebrow">Boss round</div>
        <h1>${esc(unit.title)}</h1>
        <p>12 mixed questions from this unit. No hints, no feedback until the end.</p>
      </div>

      <section class="card">
        <div class="row">
          ${ring(boss && boss.total ? Math.round((boss.best / boss.total) * 100) : 0, "lg", "gold")}
          <div class="grow">
            <h2>${boss ? "Personal best" : "Not attempted yet"}</h2>
            <p class="tiny">${boss ? `${boss.best}/${boss.total} · ${boss.attempts} attempt${boss.attempts === 1 ? "" : "s"}` : `Start every topic in this unit to unlock. ${started} of ${topics.length} started.`}</p>
          </div>
        </div>
        <div style="margin-top:14px">
          ${unlocked
            ? `<button class="btn btn-primary btn-block" data-action="start-boss" data-unit="${unit.id}">${boss ? "Start another attempt" : "Start the boss round"}</button>`
            : `<div class="bar gold"><i style="width:${Math.round((started / topics.length) * 100)}%"></i></div>
               <p class="tiny" style="margin-top:8px">${started}/${topics.length} topics started</p>`}
        </div>
      </section>

      <section class="card list">
        ${topics.map((topicId) => {
          const s = topicStats(topicId);
          return `
            <a class="list-row" href="#/practice?topic=${encodeURIComponent(topicId)}">
              <div class="grow">
                <div class="list-title">${esc(topicTitle(topicId))}</div>
                <div class="list-sub">${s.seen}/${s.total} seen · ${s.pct}% mastery</div>
              </div>
              ${s.seen ? '<span class="pill ok">Started</span>' : '<span class="pill">Start</span>'}
            </a>`;
        }).join("")}
      </section>

      <a class="btn" href="#/unit/${unit.id}">Back to unit</a>
    </div>`;
}

/* ---------------- sessions ---------------- */

function sessionItems(topicIds, count) {
  const wanted = new Set(topicIds);
  const pool = bank.items.filter((item) => wanted.has(item.topic));
  const today = todayISO();
  const entry = (item) => state.items[item.id];

  const due = pool
    .filter((item) => isDue(entry(item), today))
    .sort((a, b) => String(entry(a).due).localeCompare(String(entry(b).due)));
  const weak = pool
    .filter((item) => {
      const e = entry(item);
      return e && !isDue(e, today) && e.box <= 2;
    })
    .sort((a, b) => entry(a).box - entry(b).box || String(entry(a).last).localeCompare(String(entry(b).last)));
  const fresh = pool.filter((item) => !entry(item));
  const solid = pool.filter((item) => {
    const e = entry(item);
    return e && !isDue(e, today) && e.box > 2;
  });

  const ordered = [];
  const seen = new Set();
  for (const item of [...due, ...weak, ...fresh, ...solid]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    ordered.push(item);
  }
  return ordered.slice(0, count);
}

function bossItems(unit, count = 12) {
  const pool = unitItems(unit);
  const hard = pool.filter((item) => item.difficulty >= 2);
  const source = shuffle(hard.length >= count ? hard : pool);
  const picked = [];
  const perTopic = new Map();
  for (const item of source) {
    if ((perTopic.get(item.topic) ?? 0) >= 2) continue;
    picked.push(item);
    perTopic.set(item.topic, (perTopic.get(item.topic) ?? 0) + 1);
    if (picked.length === count) break;
  }
  if (picked.length < count) {
    for (const item of source) {
      if (picked.includes(item)) continue;
      picked.push(item);
      if (picked.length === count) break;
    }
  }
  return picked.slice(0, count);
}

function startPractice({ topics, title, back = "#/practice", unitId = null }) {
  const items = sessionItems(topics, 8);
  if (!items.length) {
    toast("No questions available for that topic yet.");
    return;
  }
  session = {
    mode: "practice",
    title,
    items,
    index: 0,
    results: [],
    startedAt: Date.now(),
    back,
    unitId,
  };
  if (unitId) setLastUnit(unitId);
  if (location.hash === "#/session") renderSession();
  else location.hash = "#/session";
}

function startReviewSession() {
  const items = dueItems(bank.items).slice(0, 12);
  if (!items.length) {
    toast("Nothing is due right now.");
    return;
  }
  session = {
    mode: "practice",
    title: "Review due",
    items,
    index: 0,
    results: [],
    startedAt: Date.now(),
    back: "#/review",
    unitId: null,
  };
  if (location.hash === "#/session") renderSession();
  else location.hash = "#/session";
}

function startMixedSession() {
  startPractice({ topics: bank.topics.map((topic) => topic.id), title: "Mixed practice", back: "#/practice" });
}

function startBossSession(unitId) {
  const unit = unitById(unitId);
  if (!unit) return;
  const topics = unitTopicIds(unit);
  if (!topics.every((id) => topicStats(id).seen > 0)) {
    toast("Start every topic in this unit first.");
    return;
  }
  session = {
    mode: "boss",
    title: `Unit ${unit.order} boss`,
    items: bossItems(unit, 12),
    index: 0,
    results: [],
    startedAt: Date.now(),
    back: `#/unit/${unit.id}`,
    unitId: unit.id,
  };
  lastWrongItems = [];
  if (location.hash === "#/session") renderSession();
  else location.hash = "#/session";
}

function renderSession() {
  if (!session) {
    location.hash = "#/practice";
    return;
  }
  if (session.finished) {
    renderSessionSummary();
    return;
  }

  const total = session.items.length;
  const index = session.index;

  app.innerHTML = `
    <div class="session-top">
      <a class="btn btn-icon btn-ghost" href="${session.back}" aria-label="Leave session">×</a>
      <div class="grow">
        <div class="tiny" style="margin-bottom:5px">${esc(session.title)} · ${index + 1}/${total}</div>
        <div class="dots" aria-hidden="true">
          ${session.items.map((_, i) => {
            const result = session.results[i];
            return `<i class="${result ? (result.correct ? "done" : "bad") : ""}"></i>`;
          }).join("")}
        </div>
      </div>
    </div>
    <div id="question"></div>`;

  const item = session.items[index];
  const mount = document.getElementById("question");
  renderQuiz(mount, item, {
    mode: session.mode,
    lesson: lessonByTopic.get(item.topic) ?? null,
    nextLabel: index === total - 1 ? (session.mode === "boss" ? "See score" : "Finish") : "Next",
    onAnswer: (correct) => {
      record(item.id, correct);
      session.results.push({ item, correct });
      setStreak(streakCount());
      updateDueBadge();
    },
    onNext: () => {
      session.index += 1;
      if (session.index >= total) {
        finishSession();
      } else {
        renderSession();
      }
    },
  });
}

function finishSession() {
  const total = session.items.length;
  const correct = session.results.filter((result) => result.correct).length;
  session.finished = true;
  session.score = correct;
  session.total = total;
  session.duration = Date.now() - session.startedAt;

  if (session.mode === "boss" && session.unitId) {
    recordBoss(session.unitId, correct, total);
  }
  lastWrongItems = session.results.filter((result) => !result.correct).map((result) => result.item);
  renderSessionSummary();
}

function renderSessionSummary() {
  const total = session.total ?? session.items.length;
  const correct = session.score ?? 0;
  const pct = total ? Math.round((correct / total) * 100) : 0;
  const duration = session.duration ?? 0;
  const missed = session.results.filter((result) => !result.correct);
  const missedTopics = [...new Set(missed.map((result) => result.item.topic))];
  const boss = session.mode === "boss";
  const grade = pct >= 90 ? "Boss down." : pct >= 70 ? "Strong round." : pct >= 50 ? "Halfway there." : "Keep building.";

  app.innerHTML = `
    <div class="stack">
      <div class="session-top">
        <a class="btn btn-icon btn-ghost" href="${session.back}" aria-label="Close summary">×</a>
        <div class="grow tiny">${esc(session.title)}</div>
      </div>

      <section class="scorecard">
        <div class="eyebrow">${boss ? "Unit boss result" : "Session complete"}</div>
        <div class="big">${correct}<small>/${total}</small></div>
        <div class="grade">${grade}</div>
        <p>${pct}% · ${fmtDuration(duration)} · +${correct * 10} XP</p>
      </section>

      ${missed.length ? `
        <section class="card">
          <h2>Worth another look</h2>
          <p class="tiny" style="margin-top:4px">${missed.length} missed question${missed.length === 1 ? "" : "s"} across ${missedTopics.length} topic${missedTopics.length === 1 ? "" : "s"}.</p>
          <div class="chips" style="margin-top:10px">
            ${missedTopics.map((topicId) => `<a class="chip coral" href="#/practice?topic=${encodeURIComponent(topicId)}">${esc(topicTitle(topicId))}</a>`).join("")}
          </div>
        </section>` : `
        <section class="card">
          <h2>Clean sheet</h2>
          <p class="tiny" style="margin-top:4px">Nothing missed. Those items will wait longer before they return.</p>
        </section>`}

      <div class="stack-sm">
        ${!boss && missed.length ? `<button class="btn btn-primary btn-block" data-action="retry-missed">Practise the ${missed.length} missed</button>` : ""}
        ${boss ? `<button class="btn btn-primary btn-block" data-action="start-boss" data-unit="${session.unitId}">Run it again</button>` : ""}
        <button class="btn btn-block" data-action="share-score" data-score="${correct}" data-total="${total}" data-pct="${pct}" data-title="${esc(session.title)}">Share score</button>
        <a class="btn btn-ghost btn-block" href="${session.back}">Back</a>
      </div>
    </div>`;
}

/* ---------------- actions ---------------- */

function handleActionClick(event) {
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;
  const action = trigger.dataset.action;

  if (action === "install") return promptInstall();
  if (action === "dismiss-install") {
    dismissInstall();
    render();
    return;
  }
  if (action === "start-mixed") return startMixedSession();
  if (action === "start-review") return startReviewSession();
  if (action === "start-boss") return startBossSession(trigger.dataset.unit);
  if (action === "retry-missed") {
    if (!lastWrongItems.length) return toast("Nothing to retry.");
    session = {
      mode: "practice",
      title: "Missed questions",
      items: lastWrongItems,
      index: 0,
      results: [],
      startedAt: Date.now(),
      back: "#/practice",
      unitId: null,
    };
    if (location.hash === "#/session") renderSession();
    else location.hash = "#/session";
    return;
  }
  if (action === "share-score") {
    const title = trigger.dataset.title || "Grammar Quest";
    const text = `${title}: ${trigger.dataset.score}/${trigger.dataset.total} (${trigger.dataset.pct}%) on Grammar Quest.`;
    shareText(text);
    return;
  }
  if (action === "export") return downloadProgress();
  if (action === "import") return document.getElementById("importFile")?.click();
  if (action === "reset") {
    if (!confirm("Reset all progress? This cannot be undone.")) return;
    reset();
    toast("Progress reset.");
    render();
  }
}

async function shareText(text) {
  if (navigator.share) {
    try {
      await navigator.share({ title: "Grammar Quest", text });
      return;
    } catch {
      // The user cancelled; fall through to the clipboard.
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("Score copied to the clipboard.");
  } catch {
    toast(text);
  }
}

function downloadProgress() {
  const blob = new Blob([exportJSON()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `grammar-quest-progress-${todayISO()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Progress exported.");
}

async function handleImport(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const result = importJSON(text);
    if (!result.ok) return toast(result.error);
    toast("Progress imported.");
    render();
  } catch {
    toast("Could not read that file.");
  }
}

/* ---------------- install & service worker ---------------- */

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    window.navigator.standalone === true
  );
}

function bindInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    toast("Installed. Open it from your home screen.");
    render();
  });
}

async function promptInstall() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (choice.outcome === "accepted") toast("Installed. Open it from your home screen.");
    else render();
    return;
  }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  toast(
    ios
      ? "On iPhone: tap Share, then Add to Home Screen."
      : "Open the browser menu, then choose Add to Home screen.",
  );
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js");
      if (registration.waiting) notifyUpdate(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            notifyUpdate(installing);
          }
        });
      });
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (updateRequested) window.location.reload();
      });
    } catch {
      // Offline support is a bonus; the app still works online.
    }
  });
}

function notifyUpdate(worker) {
  toast("A new version is ready.", {
    label: "Reload",
    onClick: () => {
      updateRequested = true;
      worker.postMessage({ type: "SKIP_WAITING" });
    },
  });
}

/* ---------------- utils ---------------- */

function prettyDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
}

boot();

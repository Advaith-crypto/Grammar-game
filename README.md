# Grammar Quest — Kerala SSLC English

A single-player, offline-capable grammar practice app for the Kerala SSLC (Class 10) English syllabus. Built as a plain HTML/CSS/JS PWA with no framework and no runtime dependencies.

**288 original questions · 24 grammar topics · 5 units / 15 chapters**

## What it does

- Practice sessions of 8 questions: due reviews first, then weak spots, then new items.
- A 60-second timer per question. Running out counts as a miss and still shows the worked explanation.
- Correct answers get speed praise from the actual timer: Outstanding (0–10s), Excellent (11–20s), Very Good (21–30s), Good (31–40s), Nice Work (41–50s), Correct! (51–59s).
- Correct answers also trigger a matching celebration: confetti bursts, a shower, moderate confetti, or sparkles, with a big tier banner. Fires on correct answers only, respects reduced-motion, and cleans itself up.
- A study lesson for every topic: 5 basic rules, two worked examples, then a direct practice link.
- Wrong answers are taught, not just marked: the same sentence is shown with the chosen answer and the correct one, followed by the rule and the topic's basics.
- Leitner spaced repetition (boxes 0–5, intervals 1/1/3/7/16/35 days).
- Mastery rings per topic and unit, plus seen/total counts.
- A 12-question boss round per unit, unlocked once every topic in the unit has been started.
- Streak, XP, accuracy and coverage stats.
- Progress stored in `localStorage` with export/import/reset.
- Installable PWA that works offline after the first load.

## Item types

| Type | Interaction |
| --- | --- |
| `mcq` | Four options, one correct |
| `transform` | Choose the correct rewrite |
| `dialogue` | Choose the best reply |
| `jumbled` | Choose the correct word order |
| `edit` | Tap the wrong word, then choose the correction |

All items are tap-only; there is no typed input in v1.

## Run locally

Service workers need HTTP, so use the bundled zero-dependency server:

```sh
npm run build     # validate content and generate data/bank.json
npm run serve     # http://localhost:4173
```

## Content

Source data lives in:

- `data/topics.json` — 24 grammar topics in 6 strands
- `data/units.json` — 5 units, 15 chapters, each chapter tagged with 3 topics
- `data/lessons.json` — 5 basic rules per topic, shown on study pages and after a miss
- `data/items/*.json` — 12 reviewed items per topic
- `data/bank.json` — generated bundle loaded by the app

`node tools/validate.mjs` checks schema, references, duplicate ids, item shapes, edit passages, unit/chapter/topic coverage, one basics lesson per topic, and the 12-items-per-topic floor.

All questions are original sentences written for this app; no textbook passages or past-paper questions are reproduced. This is a practice aid, not an official SCERT or SSLC product.

## Deploy

`.github/workflows/deploy.yml` publishes the static site to GitHub Pages on every push to `main`. Enable **Settings → Pages → Source: GitHub Actions** once in the repository.

## Structure

```
index.html            app shell
app.css               visual system (light/dark)
js/app.js             hash router, screens, sessions
js/quiz.js            question renderers
js/store.js           progress, streak, XP, backup
js/srs.js             Leitner scheduling + mastery
js/ui.js              DOM helpers
tools/build.mjs       validate + bundle data/bank.json
tools/validate.mjs    content rules
tools/serve.mjs       local static server
sw.js                 cache-first app shell, network-first bank
```

// Content validator: schema, references, duplicates and coverage.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const TOPIC_MIN = 12;
const CHOICE_TYPES = new Set(["mcq", "transform", "dialogue", "jumbled"]);
const ITEM_TYPES = new Set([...CHOICE_TYPES, "edit"]);

export function loadSource(root = process.cwd()) {
  const dataDir = path.join(root, "data");
  const topicsRaw = JSON.parse(fs.readFileSync(path.join(dataDir, "topics.json"), "utf8"));
  const unitsRaw = JSON.parse(fs.readFileSync(path.join(dataDir, "units.json"), "utf8"));
  const lessonsRaw = JSON.parse(fs.readFileSync(path.join(dataDir, "lessons.json"), "utf8"));
  const topics = Array.isArray(topicsRaw) ? topicsRaw : topicsRaw.topics;
  const units = Array.isArray(unitsRaw) ? unitsRaw : unitsRaw.units;
  const lessons = Array.isArray(lessonsRaw) ? lessonsRaw : lessonsRaw.lessons;

  const itemsDir = path.join(dataDir, "items");
  const files = fs.existsSync(itemsDir)
    ? fs.readdirSync(itemsDir).filter((name) => name.endsWith(".json")).sort()
    : [];
  const items = files.flatMap((file) => {
    const parsed = JSON.parse(fs.readFileSync(path.join(itemsDir, file), "utf8"));
    return Array.isArray(parsed) ? parsed : parsed.items ?? [];
  });

  return { topics, units, lessons, items, files, dataDir };
}

function normalize(word) {
  return String(word).toLowerCase().replaceAll("’", "'").replace(/[^a-z']/g, "");
}

export function validate({ topics, units, lessons, items }) {
  const errors = [];
  const warnings = [];
  const topicIds = new Set(topics.map((topic) => topic.id));
  const ids = new Set();
  const counts = new Map(topics.map((topic) => [topic.id, 0]));

  for (const item of items) {
    const label = item?.id ? `item ${item.id}` : "an item without an id";
    for (const field of ["id", "topic", "stem", "explanation"]) {
      if (typeof item?.[field] !== "string" || !item[field].trim()) {
        errors.push(`${label}: missing ${field}`);
      }
    }
    if (!Number.isInteger(item?.difficulty) || item.difficulty < 1 || item.difficulty > 3) {
      errors.push(`${label}: difficulty must be 1, 2 or 3`);
    }
    if (item?.reviewed !== true) errors.push(`${label}: reviewed must be true`);
    if (!ITEM_TYPES.has(item?.type)) {
      errors.push(`${label}: unknown type "${item?.type}"`);
      continue;
    }
    if (ids.has(item.id)) errors.push(`${label}: duplicate id`);
    ids.add(item.id);
    if (!topicIds.has(item.topic)) errors.push(`${label}: unknown topic "${item.topic}"`);
    else counts.set(item.topic, (counts.get(item.topic) ?? 0) + 1);

    const options = item.options;
    if (!Array.isArray(options) || options.length < 2) {
      errors.push(`${label}: options must be an array`);
      continue;
    }
    const expected = item.type === "edit" ? 3 : 4;
    if (options.length !== expected) {
      errors.push(`${label}: expected ${expected} options, found ${options.length}`);
    }
    if (new Set(options).size !== options.length) {
      errors.push(`${label}: duplicate option text`);
    }
    if (!Number.isInteger(item.answer) || item.answer < 0 || item.answer >= options.length) {
      errors.push(`${label}: answer index is out of range`);
    }
    if (item.type === "edit") {
      if (typeof item.passage !== "string" || !item.passage.trim()) {
        errors.push(`${label}: edit items need a passage`);
      } else if (typeof item.errorWord === "string") {
        const words = item.passage.split(/\s+/).map(normalize);
        const occurrences = words.filter((word) => word === normalize(item.errorWord)).length;
        if (occurrences !== 1) {
          errors.push(`${label}: errorWord must appear exactly once in the passage (found ${occurrences})`);
        }
      } else {
        errors.push(`${label}: edit items need an errorWord`);
      }
    }
  }

  for (const topic of topics) {
    const count = counts.get(topic.id) ?? 0;
    if (count < TOPIC_MIN) {
      errors.push(`topic ${topic.id}: ${count} items (minimum ${TOPIC_MIN})`);
    }
  }

  const lessonIds = new Set();
  for (const lesson of lessons ?? []) {
    if (typeof lesson?.id !== "string" || !lesson.id.trim()) {
      errors.push("a basics lesson is missing an id");
      continue;
    }
    if (lessonIds.has(lesson.id)) errors.push(`lesson ${lesson.id}: duplicate id`);
    lessonIds.add(lesson.id);
    if (!topicIds.has(lesson.id)) errors.push(`lesson ${lesson.id}: unknown topic`);
    if (!Array.isArray(lesson.points) || lesson.points.length < 3) {
      errors.push(`lesson ${lesson.id}: needs at least 3 basics points`);
    } else if (lesson.points.some((point) => typeof point !== "string" || !point.trim())) {
      errors.push(`lesson ${lesson.id}: every basics point must be text`);
    }
  }
  for (const topic of topics) {
    if (!lessonIds.has(topic.id)) errors.push(`topic ${topic.id}: missing basics lesson`);
  }

  const unitIds = new Set();
  const chapterIds = new Set();
  const referencedTopics = new Set();
  let chapterCount = 0;
  for (const unit of units) {
    if (unitIds.has(unit.id)) errors.push(`unit ${unit.id}: duplicate id`);
    unitIds.add(unit.id);
    if (!Array.isArray(unit.chapters) || !unit.chapters.length) {
      errors.push(`unit ${unit.id}: no chapters`);
      continue;
    }
    const unitTopics = new Set();
    for (const chapter of unit.chapters) {
      chapterCount += 1;
      if (!chapter.id || !chapter.title) {
        errors.push(`chapter ${chapter.id ?? "(no id)"}: id and title are required`);
      }
      if (chapterIds.has(chapter.id)) errors.push(`chapter ${chapter.id}: duplicate id`);
      chapterIds.add(chapter.id);
      if (!Array.isArray(chapter.topics) || chapter.topics.length !== 3) {
        errors.push(`chapter ${chapter.id}: expected exactly 3 topics`);
      }
      for (const topicId of chapter.topics ?? []) {
        if (!topicIds.has(topicId)) {
          errors.push(`chapter ${chapter.id}: unknown topic "${topicId}"`);
        }
        if (unitTopics.has(topicId)) {
          errors.push(`unit ${unit.id}: topic "${topicId}" is listed by more than one chapter`);
        }
        unitTopics.add(topicId);
        referencedTopics.add(topicId);
      }
    }
  }

  if (units.length !== 5) errors.push(`expected 5 units, found ${units.length}`);
  if (chapterCount !== 15) errors.push(`expected 15 chapters, found ${chapterCount}`);
  for (const topic of topics) {
    if (!referencedTopics.has(topic.id)) {
      errors.push(`topic ${topic.id}: not referenced by any unit chapter`);
    }
  }

  const matrix = units.map((unit) => {
    const unitTopics = [...new Set(unit.chapters.flatMap((chapter) => chapter.topics))];
    return {
      unit: `Unit ${unit.order} · ${unit.title}`,
      topics: unitTopics.length,
      items: unitTopics.reduce((sum, topicId) => sum + (counts.get(topicId) ?? 0), 0),
    };
  });

  if (items.length < topics.length * TOPIC_MIN) {
    warnings.push(`bank has ${items.length} items; the coverage floor is ${topics.length * TOPIC_MIN}`);
  }

  return { errors, warnings, counts, matrix, chapterCount, lessonCount: lessons?.length ?? 0 };
}

export function report(result, items, topics) {
  const lines = [];
  lines.push(`items: ${items.length} across ${topics.length} topics`);
  lines.push(`topics with ${TOPIC_MIN}+ items: ${[...result.counts.values()].filter((n) => n >= TOPIC_MIN).length}/${topics.length}`);
  lines.push(`units: ${result.matrix.length}, chapters: ${result.chapterCount}, basics lessons: ${result.lessonCount}`);
  for (const row of result.matrix) {
    lines.push(`  ${row.unit}: ${row.topics} topics, ${row.items} items`);
  }
  for (const warning of result.warnings) lines.push(`warning: ${warning}`);
  for (const error of result.errors) lines.push(`error: ${error}`);
  if (!result.errors.length) lines.push("content check: PASS");
  return lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const source = loadSource();
  const result = validate(source);
  console.log(report(result, source.items, source.topics));
  if (result.errors.length) process.exitCode = 1;
}

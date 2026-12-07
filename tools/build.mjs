// Validate the authored bank and bundle it into data/bank.json.
import fs from "node:fs";
import path from "node:path";
import { loadSource, validate, report } from "./validate.mjs";

const root = process.cwd();
const source = loadSource(root);
const result = validate(source);

console.log("Grammar Quest build");
console.log(report(result, source.items, source.topics));

if (result.errors.length) {
  console.error(`\nBuild failed: ${result.errors.length} content error(s).`);
  process.exit(1);
}

const bank = {
  version: new Date().toISOString(),
  units: source.units,
  topics: source.topics,
  lessons: source.lessons,
  items: [...source.items].sort((a, b) => a.id.localeCompare(b.id)),
};

const target = path.join(root, "data", "bank.json");
fs.writeFileSync(target, JSON.stringify(bank));
const bytes = fs.statSync(target).size;
console.log(`\nwrote ${path.relative(root, target)} (${(bytes / 1024).toFixed(1)} KB, ${bank.items.length} items)`);

if (bytes > 500 * 1024) {
  console.warn("warning: bank is over the 500 KB budget; consider splitting or trimming.");
}

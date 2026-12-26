#!/usr/bin/env node
// Guards the pull request: facts come from programs and pages we do not control.
import { readFileSync, readdirSync } from "node:fs";
import { compareVersions } from "../src/version.js";

const dir = new URL("../facts/", import.meta.url);
const NAMES = ["claude-settings.json", "claude.json", "codex-settings.json", "codex.json", "models.json", "notes.json"];
const fail = (why) => { console.error(`facts: ${why}`); process.exit(1); };
const files = readdirSync(dir).sort();
if (files.join() !== NAMES.join()) fail(`unexpected files: ${files.join(", ")}`);
const data = Object.fromEntries(files.map((name) => {
  const text = readFileSync(new URL(name, dir), "utf8");
  if (text.length > 1e6) fail(`${name} is too large`);
  return [name, JSON.parse(text)];
}));
const walk = (value, at) => {
  if (typeof value === "string") { if (at.startsWith("notes") ? /[\x00-\x1f\x7f-\x9f]/.test(value) : !/^[\w .,:;/()*-]{0,200}$/.test(value)) fail(`odd text at ${at}`); }
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { walk(k, `${at}.<key>`); walk(v, `${at}.${k}`); }
};
for (const [name, value] of Object.entries(data)) walk(value, name);
for (const tool of ["codex", "claude"]) {
  const { versions, commands, flags } = data[`${tool}.json`];
  if (versions.some((v, i) => !/^\d+\.\d+\.\d+$/.test(v) || (i && compareVersions(versions[i - 1], v) >= 0))) fail(`${tool}: versions out of order`);
  const all = [...Object.values(commands), ...Object.values(flags).flatMap(Object.values)];
  if (all.filter((f) => f.status === "supported").length < 100) fail(`${tool}: too few supported items`);
  for (const f of all) if (f.status === "removed" && !(versions.includes(f.removedIn) && compareVersions(f.last, f.removedIn) < 0)) fail(`${tool}: bad removal ${JSON.stringify(f)}`);
}
for (const [id, m] of Object.entries(data["models.json"].models)) if (!/^20\d\d-\d\d-\d\d$/.test(m.date) || !m.source.startsWith("https://")) fail(`model ${id}`);
console.log("facts look fine");

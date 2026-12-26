#!/usr/bin/env node
// Builds facts/codex-settings.json: settings that an older Codex documented and the latest one rejects.
// usage: node scripts/probe-settings.mjs <clone of github.com/openai/codex with tags> <latest codex binary>
// Step 1 reads config.schema.json from every release tag. Step 2 asks the latest binary with --strict-config,
// because a key can leave the schema and still work as an alias (agents.max_threads does).
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { compareVersions } from "../src/version.js";

const [repo, codex] = process.argv.slice(2);
if (!repo || !codex) throw new Error("usage: probe-settings.mjs <codex clone> <codex binary>");
const exec = promisify(execFile);
const versions = execFileSync("git", ["tag"], { cwd: repo, encoding: "utf8" }).split("\n")
  .map((t) => t.match(/^rust-v(\d+\.\d+\.\d+)$/)?.[1]).filter(Boolean).sort(compareVersions);

function keysOf(schema) {
  const defs = schema.definitions ?? schema.$defs ?? {}, keys = new Set();
  const walk = (node, path, seen, depth) => {
    if (!node || typeof node !== "object" || depth > 5) return;
    const ref = node.$ref?.split("/").at(-1);
    if (ref) { if (!seen.includes(ref)) walk(defs[ref], path, [...seen, ref], depth); }
    for (const c of ["allOf", "anyOf", "oneOf"]) for (const x of node[c] ?? []) walk(x, path, seen, depth);
    for (const [k, v] of Object.entries(node.properties ?? {})) {
      const next = path ? `${path}.${k}` : k;
      keys.add(next);
      walk(v, next, seen, depth + 1);
    }
    walk(node.additionalProperties, `${path}.*`, seen, depth + 1);
  };
  walk(schema, "", [], 0);
  return keys;
}

const tested = [], last = {};
let current;
for (const v of versions) {
  let text;
  try { text = execFileSync("git", ["show", `rust-v${v}:codex-rs/core/config.schema.json`], { cwd: repo, encoding: "utf8", maxBuffer: 1e8, stdio: ["ignore", "pipe", "ignore"] }); } catch { continue; }
  current = keysOf(JSON.parse(text));
  tested.push(v);
  for (const k of current) last[k] = v;
}
const home = mkdtempSync(join(process.env.PROBE_HOME ?? tmpdir(), "settings-"));
const rejected = async (key) => {
  // the missing schema file stops the run before any request
  const args = ["exec", "--strict-config", "--skip-git-repo-check", "-c", `${key.replaceAll("*", "x")}=1`, "--output-schema", join(home, "none"), "x"];
  const { stdout, stderr } = await exec(codex, args, { cwd: home, timeout: 20000, env: { PATH: process.env.PATH, HOME: home, CODEX_HOME: home } }).catch((e) => e);
  return /unknown configuration field/.test(`${stdout}${stderr}`);
};
const removed = {};
for (const key of Object.keys(last).sort()) {
  if (current.has(key) || /^(profiles|plugins)\.\*/.test(key) || removed[key.split(".").slice(0, -1).join(".")]) continue;
  if (await rejected(key)) removed[key] = { last: last[key], removedIn: tested[tested.indexOf(last[key]) + 1] };
}
writeFileSync(new URL("../facts/codex-settings.json", import.meta.url), JSON.stringify({ checkedAt: new Date().toISOString().slice(0, 10), versions: [tested[0], tested.at(-1)], removed }, null, 1) + "\n");
console.log(`${tested.length} releases, ${Object.keys(removed).length} settings gone`);

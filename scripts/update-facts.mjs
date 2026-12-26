#!/usr/bin/env node
// Brings facts/ up to date. usage: node scripts/update-facts.mjs [summary.md]
// Installs each new release of the CLIs, asks it what it accepts, and reads the official pages.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareVersions } from "../src/version.js";
import { addVersion, makeRunner } from "./lib/cli.mjs";
import { claudeModels, claudeSettings, mergeModels, openaiModels } from "./lib/pages.mjs";
import { addSettings, keysOf, rejects } from "./lib/settings.mjs";

const MAX_NEW = 20;
const today = new Date().toISOString().slice(0, 10);
const file = (name) => new URL(`../facts/${name}.json`, import.meta.url);
const read = (name) => JSON.parse(readFileSync(file(name), "utf8"));
const save = (name, data) => writeFileSync(file(name), `${JSON.stringify({ ...data, checkedAt: today }, null, 1)}\n`);
const changes = [], warnings = [], tested = [];
const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};
const schema = async (v) => keysOf(JSON.parse(await get(`https://raw.githubusercontent.com/openai/codex/rust-v${v}/codex-rs/core/config.schema.json`)));

for (const [tool, pkg] of [["codex", "@openai/codex"], ["claude", "@anthropic-ai/claude-code"]]) {
  let facts = read(tool), settings = tool === "codex" ? read("codex-settings") : null;
  const info = JSON.parse(await get(`https://registry.npmjs.org/${pkg.replace("/", "%2f")}`));
  const news = Object.keys(info.versions).filter((v) => /^\d+\.\d+\.\d+$/.test(v) && compareVersions(v, facts.versions.at(-1)) > 0).sort(compareVersions);
  if (news.length > MAX_NEW) warnings.push(`${tool}: ${news.length} new releases, tested the last ${MAX_NEW}`);
  for (const version of news.slice(-MAX_NEW)) {
    const dir = mkdtempSync(join(process.env.PROBE_HOME ?? tmpdir(), "bb-"));
    try {
      writeFileSync(join(dir, "package.json"), '{"private":true}');
      execFileSync("npm", ["install", "--no-audit", "--no-fund", "--silent", `${pkg}@${version}`], { cwd: dir, stdio: "ignore", timeout: 300000 });
      const run = makeRunner(join(dir, "node_modules/.bin", tool), dir);
      const said = await run(["--version"]);
      if (!said.includes(version)) throw new Error(`${tool} ${version} does not start`);
      const draft = structuredClone(facts), draftSettings = structuredClone(settings);
      const found = await addVersion(draft, version, run);
      if (draftSettings) found.push(...await addSettings(draftSettings, await schema(draftSettings.versions[1]), await schema(version), version, (key) => rejects(run, key, dir)));
      facts = draft; settings = draftSettings;
      tested.push(`${tool} ${version}`);
      changes.push(...found.map((c) => `${c} (${version})`));
      console.log(`${tool} ${version}: ${found.length} changes`);
    } catch (error) {
      warnings.push(`${tool} ${version}: skipped. ${error.message.split("\n")[0]}`);
      break; // later versions would hide which release made the change
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  save(tool, facts);
  if (settings) save("codex-settings", settings);
}

const models = read("models");
let pagesRead = 0;
for (const [where, source, url, parse] of [
  ["Claude API", "https://platform.claude.com/docs/en/about-claude/model-deprecations", "https://platform.claude.com/docs/en/about-claude/model-deprecations.md", claudeModels],
  ["OpenAI API", "https://developers.openai.com/api/docs/deprecations", "https://developers.openai.com/api/docs/deprecations.md", openaiModels],
]) {
  try {
    const result = mergeModels(models, parse(await get(url)), { where, source });
    changes.push(...result.changes); warnings.push(...result.warnings);
    pagesRead += 1;
  } catch (error) { warnings.push(`${where}: page not read. ${error.message}`); }
}
writeFileSync(file("models"), `${JSON.stringify({ ...models, ...(pagesRead === 2 && { checkedAt: today }) }, null, 1)}\n`);

try {
  const facts = read("claude-settings"), latest = read("claude").versions.at(-1);
  const found = claudeSettings(await get("https://code.claude.com/docs/en/settings-reference.md"));
  if (!Object.keys(facts.removed).some((k) => found.removed[k])) throw new Error("no known setting found, the format may have changed");
  for (const kind of ["removed", "deprecated"]) for (const [key, f] of Object.entries(found[kind])) {
    if (facts.removed[key] || facts[kind][key]) continue;
    if (kind === "removed") delete facts.deprecated[key];
    facts[kind][key] = { removedIn: latest, ...f };
    changes.push(`${kind}: claude setting ${key}`);
  }
  save("claude-settings", facts);
} catch (error) { warnings.push(`Claude Code settings: page not read. ${error.message}`); }

const list = (items) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "- none");
const summary = `Tested releases: ${tested.join(", ") || "none"}\n\n## Changes\n\n${list(changes)}\n\n## Please check\n\n${list(warnings)}\n`;
console.log(summary);
if (process.argv[2]) writeFileSync(process.argv[2], summary);

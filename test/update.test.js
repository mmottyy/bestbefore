import assert from "node:assert/strict";
import { test } from "node:test";
import { addEntry } from "../scripts/changelog.mjs";
import { addVersion, parseHelp } from "../scripts/lib/cli.mjs";
import { claudeModels, claudeSettings, mergeModels, openaiModels } from "../scripts/lib/pages.mjs";
import { addSettings, keysOf } from "../scripts/lib/settings.mjs";

// A stand-in CLI: `help` lists options per command, `hidden` ones work without being listed.
const fake = (help, hidden = {}) => async (args) => {
  const path = args.filter((a) => !a.startsWith("--")).join(" ");
  if (!(path in help)) return "error: unrecognized subcommand 'x'";
  if (args.includes("--help")) {
    const subs = Object.keys(help).filter((k) => k && k !== path && k.split(" ").slice(0, -1).join(" ") === path);
    return `Commands:\n${subs.map((s) => `  ${s.split(" ").at(-1)}  text`).join("\n")}\n\nOptions:\n${help[path].map((f) => `  ${f} <X>  mentions --other`).join("\n")}\n`;
  }
  const bad = args.filter((a) => a.startsWith("--")).find((a) => !help[path].includes(a) && !hidden[path]?.includes(a));
  return `error: unexpected argument '${bad}' found`;
};
const base = ["--a", "--b", "--c", "--d", "--e"];
const start = async () => {
  const facts = { tool: "t", versions: [], commands: {}, flags: {} };
  await addVersion(facts, "1.0.0", fake({ "": base, run: ["--x", "--y"], old: ["--z"] }));
  return facts;
};

test("a new version: removed, hidden and returning items", async () => {
  const facts = await start();
  assert.deepEqual(await addVersion(facts, "1.1.0", fake({ "": base, run: ["--new"] }, { run: ["--y"] })), ["removed: t old", "removed: t run --x"]);
  assert.deepEqual(facts.flags.run["--x"], { status: "removed", first: "1.0.0", last: "1.0.0", removedIn: "1.1.0" });
  assert.deepEqual(facts.flags.run["--y"], { status: "hidden", first: "1.0.0", last: "1.1.0" });
  assert.equal(facts.flags.run["--new"].first, "1.1.0");
  assert.deepEqual(await addVersion(facts, "1.2.0", fake({ "": base, run: ["--x", "--new"] }, { run: ["--y"] })), ["back: t run --x"]);
});

test("broken help output stops the update instead of removing everything", async () => {
  await assert.rejects(addVersion(await start(), "1.1.0", async () => "Segmentation fault"), /looks wrong/);
  assert.equal(parseHelp("Options:\n  --a  see --b").flags.has("--b"), false);
});

test("settings: aliases are asked again, removed ones can come back", async () => {
  const keys = (...k) => keysOf({ properties: Object.fromEntries(k.map((x) => [x, {}])) });
  const facts = { versions: ["1.0.0", "1.0.0"], aliases: [], removed: {} };
  await addSettings(facts, keys("a", "b", "c", "d"), keys("a", "b"), "1.1.0", async (k) => k === "c");
  assert.deepEqual([Object.keys(facts.removed), facts.aliases], [["c"], ["d"]]);
  await addSettings(facts, keys("a", "b"), keys("a", "b", "c"), "1.2.0", async () => true);
  assert.deepEqual([facts.removed, facts.aliases], [{ d: { last: "1.1.0", removedIn: "1.2.0" } }, []]);
  await assert.rejects(addSettings(facts, keys("a", "b", "c"), keys("a"), "1.3.0", async () => true), /looks wrong/);
});

test("official pages: only rows that are clearly about a model", () => {
  const claude = claudeModels("### 2030-01-01: X\n\n| Retirement date | Deprecated model | Recommended replacement |\n| --- | --- | --- |\n| March 5, 2030 | `claude-x-1-20290101` | `claude-x-2` or `claude-x-3` |\n\nThis retirement includes `claude-x-1`, the same model’s ID without a date.\n");
  assert.deepEqual(claude, { "claude-x-1-20290101": { date: "2030-03-05", use: "claude-x-2" }, "claude-x-1": { date: "2030-03-05", use: "claude-x-2" } });
  const openai = openaiModels("| Shutdown date | Affected model | Status | Recommended replacement | Notice date |\n| --- | --- | --- | --- | --- |\n| **Jan 4, 2030** | <a id=\"2029-x\"></a>`gpt-x`, `gpt-x-2029` | Deprecated | `gpt-y` | Jan 1, 2029 |\n| **Jan 4, 2030** | Fine-tuning of `gpt-z` | Deprecated | `gpt-y` | Jan 1, 2029 |\n");
  assert.deepEqual(openai, { "gpt-x": { date: "2030-01-04", use: "gpt-y" }, "gpt-x-2029": { date: "2030-01-04", use: "gpt-y" } });
  assert.deepEqual(claudeSettings("| [`a`](#a) | Removed in v2.1.5, with `b` | T | S |\n| [`c`](#c) | Does nothing in v2.1.6 and later | T | S |\n| [`d`](#d) | Deprecated; use `e` to x | T | S |\n| [`f`](#f) | Fine | T | S |"),
    { removed: { a: { removedIn: "2.1.5" }, c: { removedIn: "2.1.6" } }, deprecated: { d: { use: "e" } } });
});

test("a page that changed format never deletes facts", () => {
  const facts = { models: { m1: { where: "W", date: "2030-01-01" }, m2: { where: "W", date: "2030-01-01" } } };
  const result = mergeModels(facts, {}, { where: "W", source: "https://x" });
  assert.equal(Object.keys(facts.models).length, 2);
  assert.equal(result.warnings.length, 1);
  assert.deepEqual(mergeModels(facts, { m1: { date: "2030-02-01" }, m2: { date: "2030-01-01" } }, { where: "W", source: "https://x" }).changes, ["model m1: 2030-01-01 -> 2030-02-01 (W)"]);
});

test("changelog: the newest entry comes first, and odd lines are dropped", () => {
  const old = "# Changelog\n\n## 0.2.1 - 2026-12-27\n\n- x\n";
  const out = addEntry(old, "0.2.2", "2027-01-02", "Tested releases: a\n\n## Changes\n\n- removed: codex exec --x (0.181.0)\n- <img src=x>\n\n## Please check\n\n- secret note\n");
  assert.equal(out, "# Changelog\n\n## 0.2.2 - 2027-01-02\n\nFacts update / 事実データの更新\n\n- removed: codex exec --x (0.181.0)\n\n## 0.2.1 - 2026-12-27\n\n- x\n");
  assert.match(addEntry(old, "0.2.2", "2027-01-02", "## Changes\n\n- none\n"), /Nothing has changed/);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { facts, judge } from "../src/check.js";
import { parseCommands, snippets } from "../src/extract.js";

const items = (text, target) => parseCommands(text).flatMap((c) => judge(c, target)).map((f) => f.item);
const inMarkdown = (md) => [...snippets(md, "markdown")].flatMap((s) => items(s.text).map((i) => `${s.line} ${i}`));

test("reports options and subcommands the parser rejects", () => {
  for (const [text, expected] of [
    ["codex exec --full-auto hi", "--full-auto"],
    ["codex --full-auto", "--full-auto"],
    ["codex -m gpt-5 exec --json --full-auto -", "--full-auto"],
    ["cat a.md | codex exec --full-auto -", "--full-auto"],
    ["OUT=$(timeout 900 codex exec --full-auto hi)", "--full-auto"],
    ["FOO=1 npx -y codex exec --full-auto", "--full-auto"],
    [`plan.md')" | codex exec --full-auto`, "--full-auto"],
    ["codex apply abc123", "apply"],
    ["claude -p --mcp-debug hi", "--mcp-debug"],
  ]) assert.deepEqual(items(text), [expected], text);
});

test("stays quiet when it is not certain", () => {
  for (const text of [
    "codex exec --sandbox workspace-write hi",
    'codex exec "explain what --full-auto did"',
    "codex exec -- --full-auto",
    "codex exec --not-a-flag-we-know",      // may be newer than our facts
    "mytool --target codex --full-auto",    // not a codex command
    "ecc install claude --mcp-debug",
    "codex exec hi # --full-auto",
    "codex exec 'codex apply'",
  ]) assert.deepEqual(items(text), [], text);
});

test("respects the version you actually use", () => {
  assert.deepEqual(items("codex exec --full-auto", "0.146.0"), []);
  assert.deepEqual(items("codex exec --full-auto", "0.147.0"), ["--full-auto"]);
});

test("reads only the command parts of markdown", () => {
  const md = ["Run codex apply now.", "Use `codex apply` now.", "`codex apply` was removed.", "```js", "codex apply", "```", "```bash", "codex exec \\", "  --full-auto", "```", "<!-- bestbefore-ignore -->", "`codex apply`"].join("\n");
  assert.deepEqual(inMarkdown(md), ["2 apply", "8 --full-auto"]);
});

test("every suggested replacement exists in the latest version", () => {
  assert.equal(facts.codex.flags.exec["--sandbox"].status, "supported");
  assert.equal(facts.claude.flags[""]["--debug"].status, "supported");
});

test("command line: exit codes, JSON, and no terminal escapes from scanned files", () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-"));
  const bin = fileURLToPath(new URL("../bin/bestbefore.js", import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
  try {
    writeFileSync(join(dir, "AGENTS.md"), "`codex exec hi`\n");
    assert.equal(run(dir).status, 0);
    writeFileSync(join(dir, "AGENTS.md"), "`codex exec --full-auto \x1b[31m`\n");
    const bad = run(dir);
    assert.equal(bad.status, 1);
    assert.ok(!bad.stdout.includes("\x1b"));
    assert.equal(JSON.parse(run(dir, "--json").stdout).findings[0].line, 1);
    assert.equal(run(dir, "--codex", "0.146.0").status, 0);
    assert.equal(run(join(dir, "nope")).status, 2);
    assert.equal(run("--codex", "latest").status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

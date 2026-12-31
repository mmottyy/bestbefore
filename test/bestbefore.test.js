import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { facts, judge, judgeModel, judgeSetting } from "../src/check.js";
import { parseCommands, snippets } from "../src/extract.js";
import { settingsIn } from "../src/settings.js";

const items = (text, target) => parseCommands(text).flatMap((c) => judge(c, target, "2026-12-26")).map((f) => f.item.split(" ").at(-1));
const inMarkdown = (md) => [...snippets(md, "markdown")].flatMap((s) => items(s.text).map((i) => `${s.line} ${i}`));

test("reports options and subcommands the parser rejects", () => {
  for (const [text, expected] of [
    ["codex exec --full-auto hi", "--full-auto"],
    ["codex --full-auto", "--full-auto"],
    ["codex -m gpt-6.2-sol exec --json --full-auto -", "--full-auto"],
    ["cat a.md | codex exec --full-auto -", "--full-auto"],
    ["OUT=$(timeout 900 codex exec --full-auto hi)", "--full-auto"],
    ["FOO=1 npx -y codex exec --full-auto", "--full-auto"],
    [`plan.md')" | codex exec --full-auto`, "--full-auto"],
    ["codex apply abc123", "apply"],
    ["claude -p --mcp-debug hi", "--mcp-debug"],
    ["npx @openai/codex exec --full-auto", "--full-auto"],
    ["cat a.md | FOO=1 npx -y @openai/codex@latest exec --full-auto -", "--full-auto"],
    ["npx @anthropic-ai/claude-code --mcp-debug", "--mcp-debug"],
    ["npx --yes @anthropic-ai/claude-code@latest --mcp-debug", "--mcp-debug"],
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
    "npx @openai/codex@0.146.0 exec --full-auto", // that version still accepts it
    "npx -y @anthropic-ai/claude-code@2.0.0 --mcp-debug",
    "npm install -g @openai/codex exec --full-auto",
    "npx -p @openai/codex mytool exec --full-auto",
    "npx @openai/codex exec --sandbox workspace-write hi",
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

const DAY = "2026-12-26";
const inFile = (path, text) => [...settingsIn(text, path)].flatMap((s) => (s.kind === "model" ? judgeModel(s.key, DAY, s.codex) : judgeSetting(s.kind, s.key, facts[s.kind === "claude-setting" ? "claude" : "codex"].versions.at(-1))).map((f) => `${s.line} ${f.level} ${f.item}`));

test("model names: expired, expiring, and only where they are set", () => {
  assert.deepEqual(inFile("skills/a/SKILL.md", "---\nname: a\nmodel: claude-sonnet-4-5\n---\nWe compared claude-sonnet-4-5 and o3."), ["3 expired claude-sonnet-4-5"]);
  assert.deepEqual(inFile("a.md", "```yaml\nmodel: gpt-4o\n```"), ["2 soon gpt-4o"]);
  assert.deepEqual(judgeModel("gpt-4o", "2027-01-14").map((f) => f.level), ["expired"]);
  assert.deepEqual(judge(parseCommands("codex exec -m gpt-5.5 hi")[0], undefined, DAY).map((f) => f.level), ["soon"]);
  for (const md of ["```yaml\nmodel: opus\n```", "```yaml\nmodel: gpt-5.5\n```", "On Amazon Bedrock:\n```yaml\nmodel: claude-sonnet-4-5\n```", '**Response:**\n```json\n{\n "model": "gpt-4"\n}\n```'])
    assert.deepEqual(inFile("a.md", md), [], md);
  assert.deepEqual(inFile("catalog/2026-06.yaml", "model: claude-sonnet-4-5"), []);
});

test("settings: unknown to the current tool, aliases left alone", () => {
  assert.deepEqual(inFile(".codex/config.toml", "model = \"gpt-6.2-sol\"\n[agents]\nmax_threads = 6\n[tools]\nview_image = true\n[features]\nhooks = true\ntui2 = true"), ["5 expired tools.view_image", "8 expired features.tui2"]);
  assert.deepEqual(inFile("a.md", "Codex:\n```toml\n[profiles.fast]\nexperimental_instructions_file = \"a.md\"\n```"), ["4 expired profiles.fast.experimental_instructions_file"]);
  assert.deepEqual(inFile("a.md", "Other tool:\n```toml\n[tools]\nview_image = true\n```"), []);
  assert.deepEqual(inFile(".claude/settings.json", '{\n "taskOutputMaxChars": 1,\n "includeCoAuthoredBy": false\n}'), ["2 expired taskOutputMaxChars", "3 soon includeCoAuthoredBy"]);
  assert.deepEqual(items("codex exec -c tools.view_image=true hi"), ["tools.view_image"]);
});

test("settings folders: the same result wherever the scan starts", () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-"));
  const bin = fileURLToPath(new URL("../bin/bestbefore.js", import.meta.url));
  const run = (cwd, ...args) => JSON.parse(spawnSync(process.execPath, [bin, "--json", ...args], { cwd, encoding: "utf8" }).stdout).findings.map((f) => `${f.file}:${f.line} ${f.item}`);
  const put = (path, text) => { mkdirSync(join(dir, path, ".."), { recursive: true }); writeFileSync(join(dir, path), text); };
  try {
    for (const [folder, file, text, item] of [
      [".codex", "config.toml", "[tools]\nview_image = true\n", "tools.view_image"],
      [".claude", "settings.json", '{\n "taskOutputMaxChars": 1\n}\n', "taskOutputMaxChars"],
    ]) {
      put(join(folder, file), text);
      const inside = [`${file}:2 ${item}`];
      assert.deepEqual(run(dir), [`${join(folder, file)}:2 ${item}`]);
      assert.deepEqual(run(dir, join(dir, folder)), inside);
      assert.deepEqual(run(join(dir, folder)), inside);
      assert.deepEqual(run(dir, join(folder, file)), inside);
      assert.deepEqual(run(join(dir, folder), file), inside);
      put(join(folder, "sub", file), text);
      assert.deepEqual(run(join(dir, folder, "sub")), inside);
      rmSync(join(dir, folder), { recursive: true });
      // a project checked out below the settings folder is still just a project
      put(join(folder, "worktrees/app/config", file), text);
      put(join(folder, "worktrees/app/catalog.yaml"), "model: claude-sonnet-4-5\n");
      assert.deepEqual(run(join(dir, folder, "worktrees/app")), []);
      rmSync(join(dir, folder), { recursive: true });
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("--fix changes only what is safe, and leaves the rest of the file alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-"));
  const bin = fileURLToPath(new URL("../bin/bestbefore.js", import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [bin, dir, ...args], { encoding: "utf8" });
  const file = join(dir, "AGENTS.md");
  const fix = (text, ...args) => { writeFileSync(file, text); run("--fix", ...args); return readFileSync(file, "utf8"); };
  try {
    for (const [before, after] of [
      ["`codex exec --full-auto hi`\r\nkeep  \r\n", "`codex exec --sandbox workspace-write hi`\r\nkeep  \r\n"],
      ["```sh\ncodex exec \\\n  --full-auto \\\n  -m o3 hi\n```", "```sh\ncodex exec \\\n  --sandbox workspace-write \\\n  -m gpt-6.2-sol hi\n```"],
      ["`codex exec --full-auto a` or `codex exec --full-auto b`", "`codex exec --sandbox workspace-write a` or `codex exec --sandbox workspace-write b`"],
      ["---\nmodel: claude-sonnet-4-5\n---\nclaude-sonnet-4-5 was here", "---\nmodel: claude-sonnet-5-6\n---\nclaude-sonnet-4-5 was here"],
      ["`claude --mcp-debug`", "`claude --debug`"],
      ["`npx -y @openai/codex exec --full-auto hi`", "`npx -y @openai/codex exec --sandbox workspace-write hi`"],
      ["```yaml\nmodel: o1-preview\n```", "```yaml\nmodel: gpt-6.2-sol\n```"], // its listed replacement has retired too
    ]) assert.equal(fix(before), after);
    for (const same of [
      "`codex --full-auto`",
      "`codex exec -s read-only --full-auto hi`",
      "`claude --mcp-debug hi`",
      "`codex exec --full-auto hi` replaces --full-auto",
      "`codex apply x`",
      "`codex exec -m o3 'why o3?'`",
      "```yaml\nmodel: gpt-4.1\n```",
    ]) assert.equal(fix(same), same);
    assert.equal(fix("```yaml\nmodel: gpt-4.1\n```", "--strict"), "```yaml\nmodel: gpt-6-luna\n```");
    writeFileSync(file, "`codex exec --full-auto hi`");
    assert.equal(JSON.parse(run("--fix", "--json").stdout).fixed.length, 1);
    assert.equal(run("--fix").status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("skips what cannot be read, says so, and checks the rest", { skip: process.platform === "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "bb-"));
  const bin = fileURLToPath(new URL("../bin/bestbefore.js", import.meta.url));
  const user = process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : {}; // root can read everything
  const run = (path, ...args) => spawnSync(process.execPath, [bin, path, ...args], { cwd: tmpdir(), encoding: "utf8", ...user });
  try {
    chmodSync(dir, 0o755);
    mkdirSync(join(dir, "closed"));
    writeFileSync(join(dir, "a\x1b.md"), "`codex exec --full-auto`\n");
    writeFileSync(join(dir, "z.md"), "`codex exec hi`\n");
    chmodSync(join(dir, "a\x1b.md"), 0);
    chmodSync(join(dir, "closed"), 0);
    const names = ["a\x1b.md", "closed"];
    const good = run(dir);
    assert.equal(good.status, 0);
    assert.match(good.stdout, /\(1 files, 1 commands/);
    assert.match(good.stderr, /^2 could not be read and were skipped:\n/);
    assert.deepEqual(good.stderr.trimEnd().split("\n").slice(1).sort(), ["  a .md", "  closed"]);
    writeFileSync(join(dir, "z.md"), "`codex exec --full-auto`\n");
    const json = run(dir, "--json");
    assert.equal(json.status, 1);
    assert.deepEqual(JSON.parse(json.stdout).unreadable.sort(), names);
    assert.deepEqual(JSON.parse(json.stdout).findings.map((f) => f.file), ["z.md"]);
    assert.match(json.stderr, /^2 could not be read/);
    for (const name of names) {
      const only = run(join(dir, name)); // given directly
      assert.equal(only.status, 0);
      assert.match(only.stderr, /^1 could not be read and was skipped:\n/);
    }
    rmSync(join(dir, "a\x1b.md"));
    chmodSync(join(dir, "closed"), 0o755);
    assert.equal(run(dir).stderr, "");
    assert.deepEqual(JSON.parse(run(dir, "--json").stdout).unreadable, []);
  } finally {
    chmodSync(join(dir, "closed"), 0o755);
    rmSync(dir, { recursive: true, force: true });
  }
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
    writeFileSync(join(dir, "a,b%.md"), "`codex exec --full-auto`\n");
    const marks = spawnSync(process.execPath, [bin, "--github", dir], { encoding: "utf8", env: { ...process.env, GITHUB_WORKSPACE: dir } }).stdout.split("\n").filter((l) => l.startsWith("::"));
    assert.equal(marks.length, 2);
    assert.ok(marks.some((l) => l.startsWith("::error file=a%2Cb%25.md,line=1,title=bestbefore::codex exec --full-auto: ")));
    rmSync(join(dir, "a,b%.md"));
    writeFileSync(join(dir, "AGENTS.md"), "```json\n\"includeCoAuthoredBy\": false // .claude/settings.json\n```\n");
    assert.equal(run(dir).status, 0);
    assert.equal(run(dir, "--strict").status, 1);
    assert.equal(run(join(dir, "nope")).status, 2);
    assert.equal(run("--codex", "latest").status, 2);
    const version = run("--version");
    assert.equal(version.status, 0);
    assert.equal(version.stdout, `${JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version}\n`);
    assert.match(run("--help").stdout, /^  --version /m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

import { readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { parseCommands, snippets } from "./extract.js";
import { compareVersions } from "./version.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../facts/${name}.json`, import.meta.url), "utf8"));
export const facts = { codex: load("codex"), claude: load("claude") };
const notes = load("notes");

const SKIP_DIRS = new Set([".git", "node_modules", "vendor", "dist", "build", "coverage", "fixtures", "__fixtures__"]);
const SKIP_FILES = /changelog|release-?notes|history\.md|migration/i;
const kindOf = (name) => (/\.(md|mdc|mdx)$/i.test(name) ? "markdown" : /\.(sh|bash|zsh|ya?ml)$/i.test(name) ? "shell" : null);

export function* files(root) {
  if (statSync(root).isFile()) { yield root; return; }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) yield* files(path); }
    else if (entry.isFile() && kindOf(entry.name) && !SKIP_FILES.test(entry.name)) yield path;
  }
}

const removedBy = (fact, target) => fact?.status === "removed" && compareVersions(target, fact.removedIn) >= 0;

export function judge({ tool, args }, target = facts[tool].versions.at(-1)) {
  const { commands, flags } = facts[tool];
  const found = [];
  let path = "", previousWasFlag = false, open = true;
  for (const { value, quoted } of args) {
    const flag = quoted ? null : value.match(/^(--[a-zA-Z][\w-]*)(=.*)?$/);
    if (flag) {
      const fact = flags[path]?.[flag[1]];
      if (removedBy(fact, target)) found.push({ tool, path, item: flag[1], ...fact, ...notes[tool]?.[flag[1]] });
      previousWasFlag = !flag[2];
      continue;
    }
    if (!quoted && /^-[a-zA-Z]$/.test(value)) { previousWasFlag = true; continue; }
    const next = path ? `${path} ${value}` : value;
    if (open && !quoted && commands[next]) {
      if (removedBy(commands[next], target)) return [...found, { tool, path, item: value, command: true, ...commands[next] }];
      path = next;
    } else if (!previousWasFlag) open = false; // a prompt or another positional argument
    previousWasFlag = false;
  }
  return found;
}

export function scan(root, targets = {}) {
  const findings = [];
  let count = 0, commands = 0;
  for (const file of files(root)) {
    count += 1;
    const content = readFileSync(file, "utf8");
    if (!/codex|claude/.test(content)) continue;
    for (const { line, text } of snippets(content, kindOf(basename(file)))) {
      for (const command of parseCommands(text)) {
        commands += 1;
        for (const f of judge(command, targets[command.tool])) findings.push({ file: relative(root, file) || basename(file), line, text: text.trim(), ...f });
      }
    }
  }
  return { files: count, commands, findings };
}

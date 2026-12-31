import { readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { HISTORY, IGNORE, parseCommands, snippets } from "./extract.js";
import { settingsIn } from "./settings.js";
import { compareVersions } from "./version.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../facts/${name}.json`, import.meta.url), "utf8"));
export const facts = { codex: load("codex"), claude: load("claude") };
const notes = load("notes");
const { models } = load("models");
const claudeSettings = load("claude-settings");
const codexSettings = Object.entries(load("codex-settings").removed).map(([key, fact]) => ({ ...fact, match: new RegExp(`^${key.split(".").map((p) => (p === "*" ? "[^.]+" : p)).join("\\.")}(\\.|$)`) }));

export function judgeModel(id, today, inCodex = false) {
  const m = Object.hasOwn(models, id) && models[id];
  if (!m || (m.partial && !inCodex)) return []; // only a problem for Codex itself
  const past = m.date <= today;
  const why = past ? `retired ${m.date}` : `retires ${m.date}`;
  let use = m.use;
  for (const seen = new Set([id]); models[use]?.use && models[use].date <= today && !seen.has(use); use = models[use].use) seen.add(use); // the replacement may have retired too
  const fix = use && !m.partial && !(models[use]?.date <= today) ? { from: id, to: use } : undefined;
  return [{ kind: "model", item: id, level: past && !m.partial ? "expired" : "soon", why: `${why} (${m.where}${m.partial ? `; ${m.partial}` : ""})`, use, fix, source: m.source }];
}

const renamed = (from, use) => (use ? { use, fix: { from, to: use } } : {});

export function judgeSetting(kind, key, target) {
  if (kind === "codex-setting") {
    const plain = key.replace(/^profiles\.[^.]+\./, "");
    const f = codexSettings.find((c) => c.match.test(plain));
    return f && compareVersions(target, f.removedIn) >= 0 ? [{ kind, item: key, level: "expired", why: `setting known up to codex ${f.last}, unknown since ${f.removedIn}`, ...renamed(plain, notes["codex-settings"]?.[plain]?.use) }] : [];
  }
  const own = (o) => Object.hasOwn(o, key) && compareVersions(target, o[key].removedIn) >= 0 && o[key];
  const gone = own(claudeSettings.removed), old = own(claudeSettings.deprecated);
  if (gone) return [{ kind, item: key, level: "expired", why: `setting has no effect since claude ${gone.removedIn}`, source: claudeSettings.source }];
  return old ? [{ kind, item: key, level: "soon", why: `setting deprecated (claude ${old.removedIn}), still read`, use: old.use, source: claudeSettings.source }] : [];
}

const SKIP_DIRS = new Set([".git", "node_modules", "vendor", "dist", "build", "coverage", "fixtures", "__fixtures__"]);
const SKIP_FILES = /changelog|release-?notes|history\.md|migration/i;
const kindOf = (name) => (/\.(md|mdc|mdx)$/i.test(name) ? "markdown" : /\.(sh|bash|zsh|ya?ml)$/i.test(name) ? "shell" : null);
const isConfig = (path) => /(^|[\\/])(\.codex[\\/].*\.toml|\.claude[\\/].*settings[^\\/]*\.json|settings\.local\.json)$/i.test(path);

// The part of a path from .codex or .claude on, so that scanning inside one gives the same result as scanning above it.
// Below their worktrees folder is a checkout of some project, not settings of the tool.
function toolFolder(root) {
  const parts = resolve(root).split(/[\\/]/);
  const at = parts.findLastIndex((p, i) => (p === ".codex" || p === ".claude") && parts[i + 1] !== "worktrees");
  return at < 0 ? "" : parts.slice(at).join("/");
}

// Folders that cannot be read are added to `unreadable`, and the rest is still listed.
export function* files(root, unreadable = [], place = toolFolder(root)) {
  if (statSync(root).isFile()) { yield root; return; }
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { unreadable.push(root); return; }
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) yield* files(path, unreadable, join(place, entry.name)); }
    else if (entry.isFile() && (kindOf(entry.name) || isConfig(join(place, entry.name))) && !SKIP_FILES.test(entry.name)) yield path;
  }
}

const expired = (tool, path, item, { last, removedIn }) => ({ kind: "command", item: [tool, path, item].filter(Boolean).join(" "), level: "expired", why: `works in ${last}, rejected since ${removedIn}`, use: notes[tool]?.[item]?.use });

// Only where the new option means the same with the arguments around it.
function optionFix(tool, path, flag, args, i) {
  const has = (...names) => args.some((a) => !a.quoted && names.includes(a.value.split("=")[0]));
  if (args[i].value !== flag) return undefined;
  // outside exec it also set the approval policy
  if (tool === "codex" && path === "exec" && flag === "--full-auto" && !has("--sandbox", "-s", "--dangerously-bypass-approvals-and-sandbox")) return { from: flag, to: notes.codex[flag].use };
  // --debug takes an optional value, so it would swallow a following prompt
  if (tool === "claude" && flag === "--mcp-debug" && (!args[i + 1] || (!args[i + 1].quoted && args[i + 1].value.startsWith("-")))) return { from: flag, to: notes.claude[flag].use };
  return undefined;
}
const removedBy = (fact, target) => fact?.status === "removed" && compareVersions(target, fact.removedIn) >= 0;

const MODEL_FLAGS = new Set(["--model", "--fallback-model", "-m"]);
const today = () => new Date().toISOString().slice(0, 10);

function judgeValues({ tool, args }, target, day) {
  return args.flatMap(({ value }, i) => {
    const [flag, inline] = value.startsWith("--") && value.includes("=") ? [value.slice(0, value.indexOf("=")), value.slice(value.indexOf("=") + 1)] : [value, args[i + 1]?.value];
    if (args[i].quoted && !value.startsWith("--")) return [];
    if (MODEL_FLAGS.has(flag) && inline && (flag !== "-m" || tool === "codex")) return judgeModel(inline, day, tool === "codex");
    const set = tool === "codex" && (flag === "-c" || flag === "--config") && inline?.match(/^([\w.-]+)=(.*)$/);
    if (!set) return [];
    return [...judgeSetting("codex-setting", set[1], target), ...(set[1] === "model" ? judgeModel(set[2].replace(/["']/g, ""), day, true) : [])];
  });
}

export function judge(command, target = facts[command.tool].versions.at(-1), day = today()) {
  return [...judgeOptions(command, target), ...judgeValues(command, target, day)];
}

function judgeOptions({ tool, args }, target) {
  const { commands, flags } = facts[tool];
  const found = [];
  let path = "", previousWasFlag = false, open = true;
  for (const [i, { value, quoted }] of args.entries()) {
    const flag = quoted ? null : value.match(/^(--[a-zA-Z][\w-]*)(=.*)?$/);
    if (flag) {
      const fact = flags[path]?.[flag[1]];
      if (removedBy(fact, target)) found.push({ ...expired(tool, path, flag[1], fact), fix: optionFix(tool, path, flag[1], args, i) });
      previousWasFlag = !flag[2];
      continue;
    }
    if (!quoted && /^-[a-zA-Z]$/.test(value)) { previousWasFlag = true; continue; }
    const next = path ? `${path} ${value}` : value;
    if (open && !quoted && commands[next]) {
      if (removedBy(commands[next], target)) return [...found, expired(tool, path, value, commands[next])];
      path = next;
    } else if (!previousWasFlag) open = false; // a prompt or another positional argument
    previousWasFlag = false;
  }
  return found;
}

export function scan(root, targets = {}, day = today()) {
  const findings = [], unreadable = [];
  const folder = toolFolder(root);
  let count = 0, checked = 0;
  const nameOf = (path) => relative(root, path) || basename(path);
  for (const file of files(root, unreadable)) {
    let content;
    try { content = readFileSync(file, "utf8"); } catch { unreadable.push(file); continue; }
    count += 1;
    const name = nameOf(file);
    const add = (at, found) => findings.push(...found.map((f) => ({ file: name, line: at.line, text: at.text.trim(), ...f })));
    if (/codex|claude/.test(content) && kindOf(basename(file))) {
      for (const at of snippets(content, kindOf(basename(file)))) {
        for (const command of parseCommands(at.text)) {
          checked += 1;
          add(at, judge(command, targets[command.tool], day));
        }
      }
    }
    const lines = content.split(/\r?\n/);
    for (const at of settingsIn(content, folder ? join(folder, relative(root, file)) : name)) {
      checked += 1;
      if (HISTORY.test(at.text) || IGNORE.test(at.text) || IGNORE.test(lines[at.line - 2] ?? "")) continue;
      const tool = at.kind === "claude-setting" ? "claude" : "codex";
      add(at, at.kind === "model" ? judgeModel(at.key, day, at.codex) : judgeSetting(at.kind, at.key, targets[tool] ?? facts[tool].versions.at(-1)));
    }
  }
  return { files: count, checked, findings, unreadable: unreadable.map(nameOf) };
}

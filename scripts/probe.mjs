#!/usr/bin/env node
// Builds facts/<tool>.json by running real CLI versions.
// usage: node scripts/probe.mjs <tool> <dir with one npm install per version>
// Nothing is ever executed for real: every probe ends in bogus flags, so the parser always stops first.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareVersions } from "../src/version.js";

const [tool, dir] = process.argv.slice(2);
if (!tool || !dir) throw new Error("usage: probe.mjs <tool> <dir>");
const home = mkdtempSync(join(process.env.PROBE_HOME ?? tmpdir(), "probe-"));
const env = { PATH: process.env.PATH, HOME: home, CODEX_HOME: home, NO_COLOR: "1", CI: "1", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };
const versions = readdirSync(dir).filter((v) => existsSync(join(dir, v, "node_modules/.bin", tool))).sort(compareVersions);

const run = (version, args) => new Promise((done) => {
  const child = spawn(join(dir, version, "node_modules/.bin", tool), args, { env, cwd: home, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  const timer = setTimeout(() => child.kill("SIGKILL"), 20000);
  child.on("close", () => { clearTimeout(timer); done(out); });
});

function parseHelp(text) {
  const commands = [], flags = new Set();
  let section = "";
  for (const line of text.split("\n")) {
    const head = line.match(/^([A-Z][A-Za-z ]+):\s*$/);
    if (head) { section = head[1]; continue; }
    if (section === "Commands") {
      const m = line.match(/^ {2}([a-z][a-z0-9-]*(?:\|[a-z0-9-]+)*)(?=\s|$)/);
      if (m) commands.push(...m[1].split("|"));
      const alias = line.match(/\[aliases?: ([^\]]+)\]/);
      if (alias) commands.push(...alias[1].split(",").map((s) => s.trim()));
    } else {
      // only the option column, not flags mentioned in descriptions
      const m = line.match(/^\s{2,8}((?:-[A-Za-z0-9],?\s+)?--[a-zA-Z][\w-]*(?:,\s*--[a-zA-Z][\w-]*)*)/);
      if (m) for (const f of m[1].match(/--[a-zA-Z][\w-]*/g)) flags.add(f);
    }
  }
  return { commands: commands.filter((c) => c !== "help" && c.length > 1), flags };
}

async function pool(items, fn, n = 4) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await fn(queue.shift()); }));
}

const tree = {}; // version -> { "exec": Set(flags) }
await pool(versions, async (version) => {
  const seen = (tree[version] = {});
  const walk = async (path, depth) => {
    const help = parseHelp(await run(version, [...path, "--help"]));
    seen[path.join(" ")] = help.flags;
    if (depth < 2) for (const c of help.commands) await walk([...path, c], depth + 1);
  };
  await walk([], 0);
});

// Help text does not list every option, so ask the parser itself before calling anything unsupported.
// true = accepted, false = rejected by name, null = could not tell
async function accepts(version, path, flag) {
  const out = await run(version, [...path, flag, "--bb-probe-a", "--bb-probe-b"]);
  const named = [...out.matchAll(/(?:unknown option|unexpected argument) '(--[\w-]+)/g)].map((m) => m[1]);
  if (named.includes(flag)) return false;
  if (named.some((f) => f.startsWith("--bb-probe")) || new RegExp(`'${flag}[^']*'[^\\n]*(missing|required|invalid)|required for '${flag}`).test(out)) return true;
  return null;
}

const facts = { tool, checkedAt: new Date().toISOString().slice(0, 10), versions, commands: {}, flags: {} };
const latest = versions.at(-1);
const paths = new Set(versions.flatMap((v) => Object.keys(tree[v])));
const jobs = [];
for (const path of paths) {
  const inHelp = versions.filter((v) => path in tree[v]);
  facts.commands[path] = { first: inHelp[0], last: inHelp.at(-1) };
  const flags = new Set(inHelp.flatMap((v) => [...tree[v][path]]));
  facts.flags[path] = {};
  for (const flag of flags) jobs.push({ path, flag, inHelp });
}
await pool(jobs, async ({ path, flag, inHelp }) => {
  const args = path ? path.split(" ") : [];
  const known = inHelp.filter((v) => tree[v][path].has(flag));
  let first = known[0], last = known.at(-1), status = "supported", removedIn;
  if (last !== latest && path in tree[latest]) {
    for (const v of versions.slice(versions.indexOf(last) + 1)) {
      const ok = await accepts(v, args, flag);
      if (ok === true) { last = v; removedIn = undefined; }
      else if (ok === false) removedIn ??= v;
      else { status = "unknown"; }
    }
    if (last === latest) status = "hidden"; // works, but not shown in --help
    else if (status !== "unknown") status = "removed";
  } else if (last !== latest) status = "command-gone";
  facts.flags[path][flag] = { status, first, last, ...(status === "removed" && { removedIn }) };
});
for (const [path, c] of Object.entries(facts.commands)) {
  if (c.last === latest) { c.status = "supported"; continue; }
  const out = await run(latest, [...path.split(" "), "--help"]);
  c.status = /unrecognized subcommand|unknown command/.test(out) ? "removed" : "unknown";
  if (c.status === "removed") c.removedIn = versions[versions.indexOf(c.last) + 1];
}
const sort = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
facts.commands = sort(facts.commands);
facts.flags = sort(Object.fromEntries(Object.entries(facts.flags).map(([k, v]) => [k, sort(v)])));
writeFileSync(new URL(`../facts/${tool}.json`, import.meta.url), JSON.stringify(facts, null, 1) + "\n");
const all = Object.entries(facts.flags).flatMap(([p, fs]) => Object.entries(fs).map(([f, x]) => [p, f, x]));
const count = (s) => all.filter(([, , x]) => x.status === s).length;
console.log(tool, `${versions.length} versions, ${all.length} flags:`, ["supported", "hidden", "removed", "unknown", "command-gone"].map((s) => `${s} ${count(s)}`).join(", "));
for (const [p, f, x] of all.filter(([, , x]) => ["removed", "unknown"].includes(x.status))) console.log(` ${x.status}  ${tool} ${p} ${f}  last ${x.last} removedIn ${x.removedIn ?? "-"}`);
for (const [p, c] of Object.entries(facts.commands).filter(([, c]) => c.status !== "supported")) console.log(` ${c.status} command  ${tool} ${p}  last ${c.last}`);

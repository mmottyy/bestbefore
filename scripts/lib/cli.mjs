// Asks a real CLI what it accepts. Every probe ends in made-up options, so the parser stops before any work.
import { spawn } from "node:child_process";

export function makeRunner(bin, home) {
  const env = { PATH: process.env.PATH, HOME: home, CODEX_HOME: home, NO_COLOR: "1", CI: "1", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };
  return (args) => new Promise((done, fail) => {
    const child = spawn(bin, args, { env, cwd: home, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), 20000);
    child.on("error", fail);
    child.on("close", () => { clearTimeout(timer); done(out); });
  });
}

export function parseHelp(text) {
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
      // only the option column, not options mentioned in descriptions
      const m = line.match(/^\s{2,8}((?:-[A-Za-z0-9],?\s+)?--[a-zA-Z][\w-]*(?:,\s*--[a-zA-Z][\w-]*)*)/);
      if (m) for (const f of m[1].match(/--[a-zA-Z][\w-]*/g)) flags.add(f);
    }
  }
  return { commands: commands.filter((c) => c !== "help" && /^[a-z][a-z0-9-]+$/.test(c)), flags };
}

export async function pool(items, fn, n = 4) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await fn(queue.shift()); }));
}

// true = accepted, false = rejected by name, null = could not tell
export async function accepts(run, path, flag) {
  const out = await run([...path, flag, "--bb-probe-a", "--bb-probe-b"]);
  const named = [...out.matchAll(/(?:unknown option|unexpected argument) '(--[\w-]+)/g)].map((m) => m[1]);
  if (named.includes(flag)) return false;
  if (named.some((f) => f.startsWith("--bb-probe")) || new RegExp(`'${flag}[^']*'[^\\n]*(missing|required|invalid)|required for '${flag}`).test(out)) return true;
  return null;
}

// Adds one newer version to the facts. Returns what changed.
export async function addVersion(facts, version, run) {
  const tree = {};
  const walk = async (path, depth) => {
    const help = parseHelp(await run([...path, "--help"]));
    tree[path.join(" ")] = help.flags;
    if (depth < 2) for (const c of help.commands) await walk([...path, c], depth + 1);
  };
  await walk([], 0);
  // A crash or a new help format would look like "everything was removed".
  const known = Object.values(facts.commands).filter((c) => c.status === "supported").length;
  if (tree[""].size < 5 || Object.keys(tree).length < known / 2) throw new Error(`${facts.tool} ${version}: help output looks wrong (${Object.keys(tree).length} commands, expected about ${known})`);

  const changes = [], jobs = [];
  for (const path of new Set([...Object.keys(facts.commands), ...Object.keys(tree)])) {
    const label = `${facts.tool} ${path}`.trim();
    const before = facts.commands[path];
    if (tree[path]) {
      facts.commands[path] = { first: before?.first ?? version, last: version, status: "supported" };
      const flags = (facts.flags[path] ??= {});
      for (const flag of new Set([...Object.keys(flags), ...tree[path]])) {
        const old = flags[flag];
        if (tree[path].has(flag)) {
          if (old?.status === "removed") changes.push(`back: ${label} ${flag}`);
          flags[flag] = { status: "supported", first: old?.first ?? version, last: version };
        } else if (old.status !== "removed") jobs.push({ path, flag, label });
      }
    } else if (before.status !== "removed") {
      const out = await run([...path.split(" "), "--help"]);
      if (/unrecognized subcommand|unknown command/.test(out)) {
        facts.commands[path] = { ...before, status: "removed", removedIn: version };
        changes.push(`removed: ${label}`);
      } else before.status = "unknown";
    }
  }
  await pool(jobs, async ({ path, flag, label }) => {
    const old = facts.flags[path][flag];
    const ok = await accepts(run, path ? path.split(" ") : [], flag);
    if (ok) facts.flags[path][flag] = { status: "hidden", first: old.first, last: version }; // works, but not in --help
    else if (ok === false) {
      facts.flags[path][flag] = { status: "removed", first: old.first, last: old.last, removedIn: version };
      changes.push(`removed: ${label} ${flag}`);
    } else old.status = "unknown";
  });
  facts.versions.push(version);
  const sort = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  facts.commands = sort(facts.commands);
  facts.flags = sort(Object.fromEntries(Object.entries(facts.flags).map(([k, v]) => [k, sort(v)])));
  return changes.sort();
}

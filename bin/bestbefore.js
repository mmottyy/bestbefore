#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { facts, scan } from "../src/check.js";
import { applyFixes } from "../src/fix.js";

const HELP = `bestbefore - find commands, settings and model names in your AI instructions that are past their date

  npx @mmottyy/bestbefore [path]        scan a folder or file (default: .)

  --fix                        replace what has a safe replacement, then show what is left
                               (with --strict, also what ends soon)
  --json                       machine-readable output
  --github                     also mark the lines in a GitHub pull request
  --strict                     also fail on "!" (retires soon, or only partly gone)
  --codex <version>            check against this Codex version (default: ${facts.codex.versions.at(-1)})
  --claude <version>           check against this Claude Code version (default: ${facts.claude.versions.at(-1)})
  --version                    print the version of bestbefore
  --help

Exit code: 0 nothing found, 1 something has expired, 2 usage error.
Skip a line with a "bestbefore-ignore" comment on it or on the line above.`;

let options;
try {
  options = parseArgs({ allowPositionals: true, options: { fix: { type: "boolean" }, json: { type: "boolean" }, github: { type: "boolean" }, strict: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean" }, codex: { type: "string" }, claude: { type: "string" } } });
  const { values: v, positionals: p } = options;
  for (const t of ["codex", "claude"]) if (v[t] !== undefined && !/^\d+\.\d+\.\d+$/.test(v[t])) throw new Error(`--${t} needs a version such as ${facts[t].versions.at(-1)}`);
  if (p.length > 1) throw new Error("pass one path");
  if (!existsSync(p[0] ?? ".")) throw new Error(`no such path: ${p[0]}`);
} catch (error) {
  console.error(`${error.message}\n\n${HELP}`);
  process.exit(2);
}
const { values, positionals } = options;
if (values.help) { console.log(HELP); process.exit(0); }
if (values.version) { console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version); process.exit(0); }

const check = () => scan(positionals[0] ?? ".", { codex: values.codex, claude: values.claude });
let result = check();
if (values.fix) {
  const fixed = applyFixes(positionals[0] ?? ".", result.findings.filter((f) => f.level === "expired" || values.strict));
  if (fixed.length) result = check();
  result.fixed = fixed;
}
const expired = result.findings.filter((f) => f.level === "expired").length;
const clean = (s) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, " "); // scanned files are untrusted
if (values.json) console.log(JSON.stringify(result, null, 2));
else {
  for (const f of result.fixed ?? []) console.log(`fixed ${clean(f.file)}:${f.line}  ${clean(f.fix.from)} -> ${f.fix.to}`);
  if (result.fixed?.length) console.log(`\n${result.fixed.length} fixed. Read the diff before you commit: a newer model can behave, cost and accept parameters differently.\n`);
  for (const f of result.findings) {
    const text = clean(f.text);
    console.log(`${f.level === "expired" ? "✗" : "!"} ${clean(f.file)}:${f.line}\n    ${text.length > 110 ? `${text.slice(0, 107)}...` : text}\n    ${clean(f.item)}: ${f.why}${f.use ? `\n    use: ${f.use}` : ""}\n`);
  }
  console.log(`✗ ${expired} expired  ! ${result.findings.length - expired} expiring or limited  (${result.files} files, ${result.checked} commands and settings; facts checked ${facts.codex.checkedAt})`);
}
if (values.github && !values.json) {
  // file names come from the scanned repository, so escape what would start a new workflow command
  const data = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const property = (s) => data(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const root = process.env.GITHUB_WORKSPACE ?? process.cwd(), base = resolve(positionals[0] ?? ".");
  for (const f of result.findings) {
    const file = relative(root, statSync(base).isFile() ? base : join(base, f.file));
    console.log(`::${f.level === "expired" ? "error" : "warning"} file=${property(file)},line=${f.line},title=bestbefore::${data(`${f.item}: ${f.why}${f.use ? `. Use: ${f.use}` : ""}`)}`);
  }
}
if (result.unreadable.length) console.error(`${result.unreadable.length} could not be read and ${result.unreadable.length === 1 ? "was" : "were"} skipped:\n${result.unreadable.map((name) => `  ${clean(name)}`).join("\n")}`);
process.exitCode = expired || (values.strict && result.findings.length) ? 1 : 0;

#!/usr/bin/env node
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { facts, scan } from "../src/check.js";

const HELP = `bestbefore - find commands, settings and model names in your AI instructions that are past their date

  npx @mmottyy/bestbefore [path]        scan a folder or file (default: .)

  --json                       machine-readable output
  --strict                     also fail on "!" (retires soon, or only partly gone)
  --codex <version>            check against this Codex version (default: ${facts.codex.versions.at(-1)})
  --claude <version>           check against this Claude Code version (default: ${facts.claude.versions.at(-1)})
  --help

Exit code: 0 nothing found, 1 something has expired, 2 usage error.
Skip a line with a "bestbefore-ignore" comment on it or on the line above.`;

let options;
try {
  options = parseArgs({ allowPositionals: true, options: { json: { type: "boolean" }, strict: { type: "boolean" }, help: { type: "boolean", short: "h" }, codex: { type: "string" }, claude: { type: "string" } } });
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

const result = scan(positionals[0] ?? ".", { codex: values.codex, claude: values.claude });
const expired = result.findings.filter((f) => f.level === "expired").length;
if (values.json) console.log(JSON.stringify(result, null, 2));
else {
  const clean = (s) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, " "); // scanned files are untrusted
  for (const f of result.findings) {
    const text = clean(f.text);
    console.log(`${f.level === "expired" ? "✗" : "!"} ${clean(f.file)}:${f.line}\n    ${text.length > 110 ? `${text.slice(0, 107)}...` : text}\n    ${clean(f.item)}: ${f.why}${f.use ? `\n    use: ${f.use}` : ""}\n`);
  }
  console.log(`✗ ${expired} expired  ! ${result.findings.length - expired} expiring or limited  (${result.files} files, ${result.checked} commands and settings; facts checked ${facts.codex.checkedAt})`);
}
process.exitCode = expired || (values.strict && result.findings.length) ? 1 : 0;

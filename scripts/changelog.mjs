#!/usr/bin/env node
// Adds the weekly facts update to CHANGELOG.md. usage: node scripts/changelog.mjs <version> <summary.md>
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MAX = 50;
export function addEntry(changelog, version, date, summary) {
  const section = summary.split(/^## /m).find((s) => s.startsWith("Changes\n")) ?? "";
  // the summary comes from programs and pages we do not control, so keep plain lines only
  const lines = section.split("\n").filter((l) => /^- [\w .,:()>/*-]{1,200}$/.test(l) && l !== "- none");
  const shown = lines.slice(0, MAX);
  if (lines.length > MAX) shown.push(`- and ${lines.length - MAX} more`);
  if (!shown.length) shown.push("- Checked again. Nothing has changed. / 確認し直しました。変更はありません。");
  const at = changelog.indexOf("\n## ");
  if (at < 0) throw new Error("CHANGELOG.md has no entries");
  return `${changelog.slice(0, at)}\n## ${version} - ${date}\n\nFacts update / 事実データの更新\n\n${shown.join("\n")}\n${changelog.slice(at)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, summary] = process.argv.slice(2);
  const file = new URL("../CHANGELOG.md", import.meta.url);
  writeFileSync(file, addEntry(readFileSync(file, "utf8"), version, new Date().toISOString().slice(0, 10), readFileSync(summary, "utf8")));
}

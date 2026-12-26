import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Applies the replacements that are safe to make without reading the context (`fix` on a finding).
// The text must appear on the reported line exactly as often as it was reported. Otherwise nothing is changed.
export function applyFixes(root, findings) {
  const fixed = [], groups = new Map();
  for (const f of findings) {
    if (!f.fix) continue;
    const key = JSON.stringify([f.file, f.line, f.fix.from]);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const contents = new Map();
  for (const [first, ...rest] of groups.values()) {
    const path = statSync(root).isFile() ? root : join(root, first.file);
    if (!contents.has(path)) contents.set(path, readFileSync(path, "utf8").split("\n"));
    const lines = contents.get(path), start = first.line - 1;
    let end = start;
    while (/\\\s*$/.test(lines[end]) && end + 1 < lines.length) end += 1; // a command continued over several lines
    const text = lines.slice(start, end + 1).join("\n");
    const pattern = new RegExp(`(?<![\\w.-])${literal(first.fix.from)}(?![\\w.-])`, "g");
    if ((text.match(pattern) ?? []).length !== rest.length + 1) continue;
    lines.splice(start, end - start + 1, ...text.replace(pattern, () => first.fix.to).split("\n"));
    fixed.push(first, ...rest);
  }
  for (const path of new Set(fixed.map((f) => (statSync(root).isFile() ? root : join(root, f.file))))) writeFileSync(path, contents.get(path).join("\n"));
  return fixed;
}

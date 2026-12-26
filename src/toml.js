// Just enough TOML to know the full dotted name of each key. Arrays of tables and multi-line values are skipped.
const split = (s) => (s.match(/"[^"]*"|'[^']*'|[^.\s]+/g) ?? []).map((p) => p.replace(/^["']|["']$/g, ""));
export function parse(lines) {
  const out = [];
  let table = [], until = null;
  lines.forEach((raw, i) => {
    if (until) { if (raw.includes(until)) until = null; return; }
    const line = raw.trim();
    const head = line.match(/^\[(?!\[)(.+?)\]\s*(#.*)?$/);
    if (head) { table = split(head[1]); out.push({ line: i + 1, key: table.join("."), value: "" }); return; }
    if (line.startsWith("[[")) { table = null; return; }
    const m = line.match(/^((?:"[^"]*"|'[^']*'|[\w-]+)(?:\s*\.\s*(?:"[^"]*"|'[^']*'|[\w-]+))*)\s*=\s*(.*)$/);
    if (!m) return;
    const quote = m[2].match(/^("""|''')/)?.[1];
    if (quote && !m[2].slice(3).includes(quote)) until = quote;
    if (table) out.push({ line: i + 1, key: [...table, ...split(m[1])].join("."), value: m[2].replace(/\s+#.*$/, "").replace(/^(["'])(.*)\1$/, "$2") });
  });
  return out;
}

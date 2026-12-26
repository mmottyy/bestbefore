// Finds settings and model names where they are actually set, not where they are merely mentioned.
import { parse } from "./toml.js";

const MODEL = /^[a-z][a-z0-9.-]*\d[a-z0-9.-]*$/;
const CONTEXT = { codex: /codex/i, claude: /\.claude\b|claude code|settings(\.local)?\.json/i };

// Clouds and tools that host models on their own schedule, and samples of recorded output.
const OTHER_HOST = /bedrock|vertex|azure|\bkiro\b|openrouter/i;
const RECORD = /"role":\s*"assistant"|"type":\s*"message"|"usage":|\bresponse\b|\breturns\b|レスポンス|応答|响应/i;

// [{ line, key, value }] from `key: value` / "key": "value" lines
const pairs = (lines, offset = 0) => lines.flatMap((text, i) => {
  const m = text.match(/^\s*(?:-\s+)?["']?([A-Za-z_][\w.-]*)["']?\s*[:=]\s*(.*?),?\s*$/);
  return m ? [{ line: offset + i + 1, text, key: m[1], value: m[2].replace(/\s+#.*$/, "").replace(/^(["'])(.*)\1$/, "$2") }] : [];
});

// Fenced blocks and front matter, each with the prose just above it.
function blocks(content) {
  const lines = content.split(/\r?\n/), out = [];
  let open = null, i = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) { out.push({ lang: "yaml", lines: lines.slice(1, end), offset: 1, before: "" }); i = end + 1; }
  }
  for (; i < lines.length; i += 1) {
    const m = lines[i].match(/^\s*(?:>\s*)*(?:[-*]\s+|\d+\.\s+)?(`{3,}|~{3,})\s*([\w-]*)/);
    if (!m) continue;
    if (!open) open = { mark: m[1], lang: m[2].toLowerCase(), start: i + 1 };
    else if (m[1][0] === open.mark[0] && m[1].length >= open.mark.length && !m[2]) {
      out.push({ lang: open.lang, lines: lines.slice(open.start, i), offset: open.start, before: lines.slice(Math.max(0, open.start - 7), open.start).join("\n") });
      open = null;
    }
  }
  return out;
}

// Yields { line, text, kind: "model" | "codex-setting" | "claude-setting", key }
export function* settingsIn(content, path) {
  const name = path.split(/[\\/]/).at(-1);
  const inside = (dir) => path.split(/[\\/]/).includes(dir);
  const parts = /\.(md|mdc|mdx)$/i.test(name) ? blocks(content)
    : /\.toml$/i.test(name) ? [{ lang: "toml", lines: content.split(/\r?\n/), offset: 0, before: inside(".codex") ? "codex" : "" }]
    : /\.json$/i.test(name) ? [{ lang: "json", lines: content.split(/\r?\n/), offset: 0, before: inside(".claude") ? ".claude" : "" }]
    : /\.ya?ml$/i.test(name) && /(^|[\\/])\.[a-z]/i.test(path) ? [{ lang: "yaml", lines: content.split(/\r?\n/), offset: 0, before: "" }] : [];
  for (const b of parts) {
    const about = `${b.before}\n${b.lines.join("\n")}`;
    const models = !OTHER_HOST.test(`${path}\n${about}`) && !(b.lang.startsWith("json") && RECORD.test(about));
    if (b.lang === "toml") {
      for (const s of parse(b.lines)) {
        const at = { line: b.offset + s.line, text: b.lines[s.line - 1] };
        if (CONTEXT.codex.test(about)) yield { ...at, kind: "codex-setting", key: s.key };
        if (models && /(^|\.)(model|review_model)$/.test(s.key) && MODEL.test(s.value)) yield { ...at, kind: "model", key: s.value, codex: CONTEXT.codex.test(about) };
      }
    } else if (["json", "jsonc", "json5", "yaml", "yml"].includes(b.lang)) {
      for (const p of pairs(b.lines, b.offset)) {
        if (b.lang.startsWith("json") && CONTEXT.claude.test(about)) yield { ...p, kind: "claude-setting", key: p.key };
        if (models && p.key === "model" && MODEL.test(p.value)) yield { ...p, kind: "model", key: p.value };
      }
    }
  }
}

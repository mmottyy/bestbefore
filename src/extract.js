// Finds `codex ...` / `claude ...` invocations in text. Nothing found here is ever executed.
const TOOLS = new Set(["codex", "claude"]);
// Only the newest version: a pinned one may still accept what later versions reject.
const PACKAGES = new Map([["@openai/codex", "codex"], ["@anthropic-ai/claude-code", "claude"]].flatMap(([name, tool]) => [[name, tool], [`${name}@latest`, tool]]));
const WRAPPERS = new Set(["sudo", "env", "exec", "time", "nohup", "npx", "command", "then", "do", "else", "if", "while", "!", "$", "%", ">", "&&", "||", "|", ";", "&", "(", "$(", "{"]);
const OPERATORS = /^(\|\||&&|[|;&()<>`])/;

// Minimal shell tokenizer: keeps track of quoting so flags inside prompts are not read as options.
export function tokenize(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i])) { i += 1; continue; }
    if (text[i] === "#" && (i === 0 || /\s/.test(text[i - 1]))) break;
    if (text.startsWith("$(", i)) { tokens.push({ value: "$(", op: true }); i += 2; continue; }
    const op = text.slice(i).match(OPERATORS);
    if (op) { tokens.push({ value: op[0], op: true }); i += op[0].length; continue; }
    let value = "", quoted = false, rest;
    while (i < text.length && !/\s/.test(text[i]) && !OPERATORS.test(text.slice(i))) {
      const c = text[i];
      if (c === '"' || c === "'") {
        quoted = true;
        let end = i + 1;
        while (end < text.length && text[end] !== c) end += c === '"' && text[end] === "\\" ? 2 : 1;
        if (end >= text.length) rest = text.slice(i + 1); // never closed: the quote may have opened on an earlier line
        value += text.slice(i + 1, end);
        i = end + 1;
      } else if (c === "\\") { value += text[i + 1] ?? ""; i += 2; }
      else { value += c; i += 1; }
    }
    tokens.push({ value, quoted, rest });
  }
  return tokens;
}

function atCommandPosition(tokens, i) {
  let p = i - 1;
  while (p >= 0) {
    const { value, op, quoted } = tokens[p];
    if (op || (!quoted && WRAPPERS.has(value))) return true;
    if (/^[A-Za-z_]\w*=/.test(value)) { p -= 1; continue; }
    if (/^(\d+[smh]?|-y|--yes)$/.test(value) && p > 0) { p -= 1; continue; } // timeout 900 codex, npx -y codex
    return !quoted && /^g?timeout$/.test(value);
  }
  return true;
}

// npx @openai/codex, npx -y @openai/codex@latest. Not npm install -g @openai/codex.
function runByNpx(tokens, i) {
  let p = i - 1;
  while (p >= 0 && !tokens[p].quoted && /^(-y|--yes)$/.test(tokens[p].value)) p -= 1;
  return p >= 0 && !tokens[p].quoted && tokens[p].value === "npx";
}

export function parseCommands(text) {
  const tokens = tokenize(text);
  const found = [];
  tokens.forEach((token, i) => {
    if (token.quoted || token.op) return;
    const tool = PACKAGES.get(token.value) ?? token.value;
    if (!TOOLS.has(tool) || !(PACKAGES.has(token.value) ? runByNpx(tokens, i) : atCommandPosition(tokens, i))) return;
    const args = [];
    for (let j = i + 1; j < tokens.length && !tokens[j].op; j += 1) {
      if (tokens[j].value === "--" && !tokens[j].quoted) break;
      args.push(tokens[j]);
    }
    found.push({ tool, args });
  });
  const rest = tokens.at(-1)?.rest;
  return found.length || !rest ? found : parseCommands(rest);
}

export const HISTORY = /\b(removed|deprecated|no longer|obsolete|legacy|formerly|renamed)\b|廃止|削除され|非推奨|使えなく|以前は/i;
export const IGNORE = /bestbefore-ignore/;

// Yields { line, text } for every piece of a file that is meant to be a command.
export function* snippets(content, kind) {
  const lines = content.split(/\r?\n/);
  let fence = null;
  for (let n = 0; n < lines.length; n += 1) {
    const raw = lines[n];
    const skip = IGNORE.test(raw) || (n > 0 && IGNORE.test(lines[n - 1]));
    if (kind === "markdown") {
      const mark = raw.match(/^\s*(?:>\s*)*(?:[-*]\s+|\d+\.\s+)?(`{3,}|~{3,})(.*)$/);
      if (mark && (!fence || (mark[1][0] === fence.mark[0] && mark[1].length >= fence.mark.length && !mark[2].trim()))) {
        const lang = mark[2].trim().split(/\s/)[0].toLowerCase();
        fence = fence ? null : { mark: mark[1], shell: /^(|sh|bash|zsh|shell|console|terminal|text|txt|shell-session|powershell)$/.test(lang) };
        continue;
      }
    }
    const start = n;
    if (kind === "shell" || fence) {
      if (fence && !fence.shell) continue;
      let text = raw;
      while (/\\\s*$/.test(text) && n + 1 < lines.length && !/^\s*(`{3,}|~{3,})/.test(lines[n + 1])) text = text.replace(/\\\s*$/, " ") + lines[(n += 1)];
      const comment = text.match(/#.*$/)?.[0] ?? "";
      if (!skip && !HISTORY.test(comment)) yield { line: start + 1, text: text.replace(/^\s*[$%>]\s+/, "") };
    } else if (!skip && !HISTORY.test(raw)) {
      for (const m of raw.matchAll(/(`+)([^`]+)\1/g)) yield { line: n + 1, text: m[2].trim() };
    }
  }
}

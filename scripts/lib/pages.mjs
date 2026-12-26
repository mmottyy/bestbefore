// Reads the official tables. A row that is not understood is ignored, and nothing is ever deleted here.
const ID = /^(claude-[a-z0-9.-]+|gpt-[a-z0-9.-]+|o[1-9][a-z0-9.-]*|codex-[a-z0-9.-]+|chatgpt-[a-z0-9.-]+)$/;
const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const ids = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
// the cell must hold model names only, so "fine-tuning of `x`" is not taken as "x is gone"
const onlyIds = (cell) => (/^[\s,*]*$/.test(cell.replace(/`[^`]+`/g, "").replace(/<a id="[^"]*"><\/a>|\band\b|<br\s*\/?>/g, "")) ? ids(cell).filter((i) => ID.test(i)) : []);
export const isoDate = (text) => {
  const m = text.replace(/\*/g, "").match(/^([A-Z][a-z]{2})[a-z]* (\d{1,2}), (\d{4})$/);
  const month = m && ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(m[1]) + 1;
  return month ? `${m[3]}-${String(month).padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
};

export function claudeModels(md) {
  const found = {};
  for (const section of md.split(/^### /m).slice(1)) {
    const rows = section.split("\n").filter((l) => l.startsWith("|")).map(cells).filter((c) => c.length === 3 && isoDate(c[0]));
    for (const [date, model, use] of rows) for (const id of onlyIds(model)) found[id] = { date: isoDate(date), use: ids(use)[0] };
    const alias = section.match(/includes `([^`]+)`, the same model/)?.[1];
    if (alias && ID.test(alias) && rows.length === 1) found[alias] = { date: isoDate(rows[0][0]), use: ids(rows[0][2])[0] };
  }
  return found;
}

export function openaiModels(md) {
  const found = {};
  let use = -1;
  for (const line of md.split("\n")) {
    if (!line.trim().startsWith("|")) { use = -1; continue; }
    const c = cells(line);
    if (/^shutdown date$/i.test(c[0])) { use = c.findIndex((h) => /replacement/i.test(h)); continue; }
    const date = isoDate(c[0]);
    if (use < 0 || !date) continue;
    const next = ids(c[use] ?? "")[0];
    for (const id of onlyIds(c[1])) found[id] = { date, ...(next && ID.test(next) && { use: next }) };
  }
  return found;
}

export function claudeSettings(md) {
  const removed = {}, deprecated = {};
  for (const [, key, text] of md.matchAll(/^\| \[`([A-Za-z]\w*)`\]\([^)]*\) \| (.+?) \| [^|]*\| [^|]*\|$/gm)) {
    const gone = text.match(/^(?:Removed in|Does nothing in) v(\d+\.\d+\.\d+)/);
    const old = text.match(/^Deprecated; use `([\w.]+)`/);
    if (gone) removed[key] = { removedIn: gone[1] };
    else if (old) deprecated[key] = { use: old[1] };
  }
  return { removed, deprecated };
}

// Merges one source into models.json. Entries missing from the page are kept and reported.
export function mergeModels(facts, found, { where, source }) {
  const changes = [], warnings = [];
  const mine = Object.keys(facts.models).filter((id) => facts.models[id].where === where);
  const missing = mine.filter((id) => !found[id]);
  if (mine.length && missing.length > mine.length / 4) return { changes, warnings: [`${where}: ${missing.length} of ${mine.length} known models are missing from the page. Its format may have changed, so nothing was updated.`] };
  if (missing.length) warnings.push(`${where}: no longer on the page, kept as is: ${missing.join(", ")}`);
  for (const [id, f] of Object.entries(found)) {
    const old = facts.models[id];
    if (old && old.where !== where) continue;
    if (!old) changes.push(`model ${id}: ends ${f.date} (${where})`);
    else if (old.date !== f.date) changes.push(`model ${id}: ${old.date} -> ${f.date} (${where})`);
    else if (old.use !== f.use && f.use) changes.push(`model ${id}: use ${f.use}`);
    facts.models[id] = { where, date: f.date, ...((f.use ?? old?.use) && { use: f.use ?? old.use }), source };
  }
  return { changes, warnings };
}

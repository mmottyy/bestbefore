import { join } from "node:path";

export function keysOf(schema) {
  const defs = schema.definitions ?? schema.$defs ?? {}, keys = new Set();
  const walk = (node, path, seen, depth) => {
    if (!node || typeof node !== "object" || depth > 5) return;
    const ref = node.$ref?.split("/").at(-1);
    if (ref && !seen.includes(ref)) walk(defs[ref], path, [...seen, ref], depth);
    for (const c of ["allOf", "anyOf", "oneOf"]) for (const x of node[c] ?? []) walk(x, path, seen, depth);
    for (const [k, v] of Object.entries(node.properties ?? {})) {
      const next = path ? `${path}.${k}` : k;
      keys.add(next);
      walk(v, next, seen, depth + 1);
    }
    walk(node.additionalProperties, `${path}.*`, seen, depth + 1);
  };
  walk(schema, "", [], 0);
  return keys;
}

// A key can leave the schema and still work as an alias, so ask the program itself.
export async function rejects(run, key, home) {
  // the missing schema file stops the run before any request
  const out = await run(["exec", "--strict-config", "--skip-git-repo-check", "-c", `${key.replaceAll("*", "x")}=1`, "--output-schema", join(home, "none"), "x"]);
  return /unknown configuration field/.test(out);
}

export async function addSettings(facts, before, after, version, isRejected) {
  if (after.size < before.size / 2) throw new Error(`codex ${version}: settings schema looks wrong (${after.size} keys, was ${before.size})`);
  const changes = [], last = facts.versions[1];
  for (const key of Object.keys(facts.removed)) if (after.has(key)) { delete facts.removed[key]; changes.push(`back: codex setting ${key}`); }
  const aliases = [];
  for (const key of [...new Set([...facts.aliases, ...before])].sort()) {
    if (after.has(key) || /^(profiles|plugins)\.\*/.test(key) || facts.removed[key.split(".").slice(0, -1).join(".")]) continue;
    if (await isRejected(key)) { facts.removed[key] = { last, removedIn: version }; changes.push(`removed: codex setting ${key}`); }
    else aliases.push(key);
  }
  facts.aliases = aliases;
  facts.versions[1] = version;
  return changes;
}

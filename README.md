# bestbefore

[日本語](README.ja.md)

Your AI instructions have a best-before date. `bestbefore` finds commands, settings and model names in `AGENTS.md`, `CLAUDE.md`, skills and docs that Codex, Claude Code or the model API no longer accepts.

```output
$ npx @mmottyy/bestbefore
✗ skills/review/SKILL.md:21
    codex exec --full-auto -
    codex exec --full-auto: works in 0.146.0, rejected since 0.147.0
    use: --sandbox workspace-write

! .github/workflows/review.yml:63
    model: claude-opus-4-5-20251101
    claude-opus-4-5-20251101: retires 2027-01-22 (Claude API)
    use: claude-opus-5-6

✗ 1 expired  ! 1 expiring or limited  (18 files, 7 commands and settings; facts checked 2026-12-26)
```

No dependencies, no network, no AI, no API key.

## What counts as expired

| | Reported when | Evidence |
|---|---|---|
| Options and subcommands | an earlier version had it and a later one rejects it by name | real CLI versions, asked one by one |
| Codex settings | an earlier release documented it and the latest one rejects it | `config.schema.json` of every release, then `codex --strict-config` |
| Claude Code settings | the official reference says it was removed or does nothing | [settings reference](https://code.claude.com/docs/en/settings-reference) |
| Model names | the official retirement date has passed | [Claude](https://platform.claude.com/docs/en/about-claude/model-deprecations), [OpenAI](https://developers.openai.com/api/docs/deprecations), [Codex](https://learn.chatgpt.com/docs/models.md) |

`!` means it still works, but retires soon, is deprecated, or is gone for some sign-ins only. Anything we do not know is left alone.

Reading `--help` is not enough: it does not list every option. Versions between two tested ones may be untested, so a change can be a little earlier than "since".

## Use it

```sh
npx @mmottyy/bestbefore [path]             # default: current folder
npx @mmottyy/bestbefore ~/.codex           # your own settings (also ~/.claude)
npx @mmottyy/bestbefore --codex 0.146.0    # check against the version you use
npx @mmottyy/bestbefore --strict           # also fail on "!"
npx @mmottyy/bestbefore --fix              # replace what is safe to replace
npx @mmottyy/bestbefore --json
```

Exit code: `0` nothing expired, `1` something has expired, `2` usage error, so it works in CI as is. Files and folders that cannot be read are skipped and listed on stderr; they do not change the exit code.

To keep a line on purpose, put `bestbefore-ignore` in a comment on it or on the line above. Lines that say "removed" or "deprecated" are skipped.

## Fix

`--fix` edits the files in place, then reports what is left. It changes only lines it can change without guessing: a retired model name to the officially recommended one, or an option to its exact replacement. A line stays as it is when the old text appears more often than expected, or when the new option would clash with the arguments around it.

Read the diff before you commit. A newer model can behave and cost differently, and may reject parameters the old one accepted.

## On GitHub

```yaml
# .github/workflows/bestbefore.yml
name: bestbefore
on:
  pull_request:
  schedule:
    - cron: "23 22 * * 0" # models retire on a date, even when your files do not change
permissions:
  contents: read
jobs:
  bestbefore:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: mmottyy/bestbefore@v0
```

Expired lines are marked in the pull request. Inputs: `path` (default `.`) and `strict` (`"true"` to also fail on `!`). Each run uses the newest facts from npm.

## What it does not do

- Model names are checked only where they are set (`model:`, `--model`), not in prose. Dates are those of the Claude and OpenAI APIs. Blocks that mention Bedrock, Vertex, Azure, OpenRouter or Kiro are skipped, because those follow their own schedules.
- A retired model name may still be redirected by the tool that reads it. It is worth changing either way.
- It reads Markdown, shell scripts, YAML, and the settings files under `.codex/` and `.claude/`. Changelogs, `node_modules` and `fixtures` are skipped.
- It never runs anything found in your files, and edits them only with `--fix`.

## How the facts stay fresh

Every Saturday morning (Japan time) a workflow installs each new release of Codex and Claude Code, asks it what it still accepts, reads the official retirement pages, and opens a pull request with what changed. A person merges it, which publishes a new npm version.

- The job that runs new releases has no write access. A second job takes only the JSON files, checks them, and opens the pull request.
- If a page or a help screen changes its format, the update stops or warns. It never deletes facts it could not read.
- `facts/notes.json` (replacements) and the Codex sign-in dates in `facts/models.json` are kept by hand.

To run it yourself: `node scripts/update-facts.mjs`. On GitHub, turn on Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests".

See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## License

MIT

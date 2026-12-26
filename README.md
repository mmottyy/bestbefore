# bestbefore

[日本語](README.ja.md)

Your AI instructions have a best-before date. `bestbefore` finds commands in `AGENTS.md`, `CLAUDE.md`, skills and docs that the current Codex or Claude Code no longer accepts.

```output
$ npx bestbefore
✗ skills/review/SKILL.md:21
    codex exec --full-auto -
    codex exec --full-auto works in 0.146.0, rejected since 0.147.0
    use: --sandbox workspace-write

1 out of date  (18 files, 7 codex/claude commands; facts checked 2026-12-26)
```

No dependencies, no network, no AI, no API key.

## Why not just read `--help`?

Because `--help` does not list every option. We install real versions of each CLI and ask its parser. An item is reported only if **an earlier version had it and a later version rejected it by name**. Anything else, including options we have never seen, is left alone.

`facts/*.json` holds the result: which version last accepted an item, and the first tested version that rejected it. Versions in between may be untested, so the real change can be a little earlier than "rejected since".

## Use it

```sh
npx bestbefore [path]             # default: current folder
npx bestbefore --codex 0.146.0    # check against the version you use
npx bestbefore --json
```

Exit code: `0` nothing found, `1` something is out of date, `2` usage error, so it works in CI as is.

To keep a line on purpose, put `bestbefore-ignore` in a comment on it or on the line above. Lines that say "removed" or "deprecated" are skipped.

## What it does not do

- It checks options and subcommands of `codex` and `claude` only. Not settings keys, model names, or prose.
- It reads Markdown, shell scripts and YAML. Changelogs, `node_modules` and `fixtures` are skipped.
- It never runs anything found in your files, and never edits them.

## Update the facts

Install the versions to compare, one folder each (`versions/codex/0.180.0/node_modules/...`), then:

```sh
node scripts/probe.mjs codex versions/codex
```

Every probe ends in made-up options, so the CLI stops at argument parsing and does no work.

## License

MIT

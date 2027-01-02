# Changelog / 更新履歴

## 0.2.6 - 2027-01-02

Facts update / 事実データの更新

- Checked again. Nothing has changed. / 確認し直しました。変更はありません。

## 0.2.5 - 2027-01-01

- Skip files and folders that cannot be read, list them on stderr and in `--json` (`unreadable`), and check the rest.
  読めないファイルやフォルダは飛ばして残りを調べ、その名前を標準エラーと `--json`（`unreadable`）で知らせる。

## 0.2.4 - 2026-12-30

- Find expired settings when you scan `~/.codex`, `~/.claude` or a file in them directly.
  `~/.codex` や `~/.claude`、その中のファイルを直接調べたときも、設定の期限切れを見つける。

## 0.2.3 - 2026-12-28

- Also check commands run by package name, such as `npx @openai/codex` and `npx @anthropic-ai/claude-code`. Pinned versions are left alone.
  `npx @openai/codex` や `npx @anthropic-ai/claude-code` のように、パッケージ名で書かれたコマンドも調べる。版を指定したものは調べない。

## 0.2.2 - 2026-12-27

- Add `--version`, which prints the version of bestbefore.
  bestbefore 自身の版を表示する `--version` を追加。

## 0.2.1 - 2026-12-27

- Add `--fix`, which replaces retired model names and removed options where that is safe.
  見つけた期限切れのうち、安全に置き換えられるものを直す `--fix` を追加。
- When the recommended model has retired too, suggest the one after it.
  推奨先のモデルも終了していれば、使えるものまでたどって案内する。

## 0.2.0 - 2026-12-26

- Add a GitHub Action: `uses: mmottyy/bestbefore@v0`.
  ほかのリポジトリの CI に 1 行で入れられるようにした。
- Add `--github`, which marks the lines in a pull request.
  PR の画面で、期限切れの行に印を付ける `--github` を追加。

## 0.1.1 - 2026-12-26

- Prepare a new npm version after each weekly facts update. No change in behavior.
  毎週の事実データの更新を npm に届ける仕組みを追加。動作の変更はなし。

## 0.1.0 - 2026-12-26

- First release: options and subcommands of Codex and Claude Code, their settings, and Claude and OpenAI model names.
  最初の公開。Codex と Claude Code のオプション・サブコマンド・設定、Claude と OpenAI のモデル名を調べる。

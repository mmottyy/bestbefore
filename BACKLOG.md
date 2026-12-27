# BACKLOG

上から順に、1日1つずつ AI が実装して PR にします。進め方は `AGENTS.md` の「毎日の作業」にあります。

## 次にやる

- [ ] `npx` のパッケージ名で書かれたコマンドも調べる
  - 今は `codex exec --full-auto` は見つけるが、`npx @openai/codex exec --full-auto` と `npx @anthropic-ai/claude-code --mcp-debug` を見逃す。 <!-- bestbefore-ignore -->
  - できあがり：上の2つと、`npx -y`、`@latest` 付きも期限切れとして見つける。`npm install -g @openai/codex` のような、実行ではない行は今までどおり報告しない。
  - パッケージ名に `@0.146.0` のような版が付いていたら調べない。その版ではまだ使えるかもしれないため。

## 相談してから決める

ここは AI が勝手に始めない。

- Gemini CLI への対応。いくつもの版を実際に入れて調べる必要がある。

## 終わった

- [x] `--version` で、bestbefore 自身の版を表示する
  - 今は「知らないオプション」として終了コード 2 になる。
  - できあがり：`npx @mmottyy/bestbefore --version` が `package.json` の版だけを1行で出し、終了コード 0 で終わる。`--help` にも載っている。

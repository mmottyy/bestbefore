# bestbefore

[English](README.md)

AIへの指示書にも、賞味期限があります。`bestbefore` は、`AGENTS.md`・`CLAUDE.md`・スキル・手順書に書かれたコマンド、設定キー、モデル名のうち、もう使えないものを見つけます。

```sh
npx @mmottyy/bestbefore [場所]             # 省略すると今のフォルダ
npx @mmottyy/bestbefore ~/.codex           # 自分のパソコンの設定を調べる（~/.claude も同じ）
npx @mmottyy/bestbefore --codex 0.146.0    # 使っている版に合わせて調べる
npx @mmottyy/bestbefore --strict           # 「!」も失敗として扱う
npx @mmottyy/bestbefore --fix              # 安全に置き換えられるものを直す
npx @mmottyy/bestbefore --json
```

依存パッケージ、通信、AI、APIキーは使いません。終了コードは、期限切れなしが `0`、ありが `1`、使い方の誤りが `2` です。読めないファイルやフォルダは飛ばし、名前を標準エラーに出します。終了コードには影響しません。

## 直す

`--fix` は、ファイルをその場で書き換え、残ったものを表示します。直すのは、推測なしで置き換えられる行だけです。終了したモデル名は公式の推奨モデルに、オプションは同じ意味の新しい書き方に変えます。同じ文字が予想より多くある行や、前後の指定とぶつかる行は、そのまま残します。

コミットの前に差分を読んでください。新しいモデルは、動きや料金が違い、前のモデルで使えた指定を受け付けないことがあります。

## GitHub で自動で調べる

```yaml
# .github/workflows/bestbefore.yml
name: bestbefore
on:
  pull_request:
  schedule:
    - cron: "23 22 * * 0" # モデルの終了は日付で来るので、変更がなくても週に1回調べる
permissions:
  contents: read
jobs:
  bestbefore:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: mmottyy/bestbefore@v0
```

期限切れの行には、PR の画面で印が付きます。`path`（調べる場所）と `strict`（`"true"` で「!」も失敗にする）を指定できます。事実データは、毎回 npm の最新を使います。

## 判定のしかた

| 対象 | 期限切れとする条件 |
|---|---|
| オプション・サブコマンド | 前の版にあり、後の版が名指しで拒否した（実際の版で確認） |
| Codex の設定キー | 前の版の設定一覧にあり、最新版が拒否した（実際の版で確認） |
| Claude Code の設定キー | 公式の一覧に「削除」「効果なし」と書いてある |
| モデル名 | 公式の提供終了日を過ぎた |

`!` は、まだ使えるが、もうすぐ終わる、非推奨、または一部のサインイン方法では使えないものです。知らないものは報告しません。

## できないこと

- モデル名は `model:` や `--model` で指定している場所だけを見ます。文章の中は見ません。
- 終了日は Claude と OpenAI の API のものです。Bedrock・Vertex・Azure・OpenRouter・Kiro に触れている部分は、予定が違うので飛ばします。
- 終了したモデル名でも、使うツールが別のモデルに読み替えることがあります。
- ファイルに書かれたコマンドは実行しません。書き換えは `--fix` を付けたときだけです。

わざと残す行には、その行か1行上に `bestbefore-ignore` とコメントを書きます。

## 事実データの更新

毎週土曜の朝、GitHub Actions が新しい版の Codex と Claude Code を入れて確かめ、公式の終了予定も読み、変わった点を PR にします。人がマージすると、npm に新しい版が公開されます。

- 新しい版を動かすジョブには、書き込み権限がありません。別のジョブが JSON だけを受け取り、検査してから PR を出します。
- ページの形が変わって読めないときは、事実を消さずに知らせます。
- `facts/notes.json`（代わりの書き方）と、Codex のサインイン方法による終了日は、手で直します。

版ごとの変更は [CHANGELOG.md](CHANGELOG.md) にあります。

## ライセンス

MIT

# roster

Product Manager（人）を Claude Code の各担当が助けるための skill の一式と、担当のあいだの決まりを受け持つ `roster` の CLI。
担当の一覧は、ドキュメントの [skill](https://uraitakahito.github.io/roster/skill/) の頁にある。
課題管理（Jira・GitHub の Issue）は、project ごとに設定で選ぶ。担当の居場所は cmux が並べ、担当どうしのメッセージは、メッセージキュー（NATS JetStream）で配る。

## ドキュメント

https://uraitakahito.github.io/roster/

## 起動

Node は `.node-version` の version を nodenv で入れ、pnpm は corepack で出す（[はじめる](https://uraitakahito.github.io/roster/getting-started/)）。

```sh
cd <roster の置き場所>/cli && pnpm install --frozen-lockfile   # cli/ で打つ（corepack は cli/package.json の packageManager で pnpm の版を決める）
<roster の置き場所>/cli/bin/roster start <作業する folder>   # その terminal で TPM 担当が起きる（--print なら、起こす 1 行を出すだけ）
```

model・effort・permission mode の既定は、環境変数 `ROSTER_MODEL`・`ROSTER_EFFORT`・`ROSTER_PERMISSION_MODE` で替えられる（shell の profile で export すると、TPM 担当にも起こす担当にも効く。[設定](https://uraitakahito.github.io/roster/configuration/#model-などの既定の環境変数任意)）。

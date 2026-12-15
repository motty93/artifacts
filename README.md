# artifacts

Claude で作った HTML 資料（Artifact）のうち、手元に残して人に URL で渡すものを置き、Cloudflare Workers で配るリポジトリ。

claude.ai の Artifact は既定で非公開で、共有メニューを操作しないと他人は開けない。渡す相手が決まっている資料や、あとから参照する資料はここに置いて自分のドメインで配る。

| サイト | 置き場 | URL | 誰が開けるか |
|---|---|---|---|
| 公開 | `sites/public/` | https://artifacts.motty93.com | URL を知っていれば誰でも |
| 非公開 | `sites/private/` | https://artifacts-private.motty93.com | Cloudflare Access でログインした人だけ |

Worker を 2 つに分けているのは、Cloudflare Access が Worker 単位（Settings > Access の All traffic）で掛かるため。1 つの Worker にパスで混ぜると出し分けられない。

**会社の機密を含む資料はここに置かない。** polaris の中身・顧客データ・社外に出せない数字を含む資料は、polaris の `docs/artifacts/` に置いて `artifacts.growthhack.dev` で配る。ここは個人アカウント（motty93.com）で、会社の権限管理の外にある。

## 置き方

`sites/<public|private>/<topic>/YYYYMMDD-<slug>.html`

- `topic`: 何についての資料か。英小文字の kebab-case で 2〜3 語（例: `cloudflare-workers`、`bigquery-cost`）
- 日付: 作成日（例: `20261215`）
- `slug`: フォルダの中での役割。英小文字の kebab-case で 1〜4 語。`topic` の語は繰り返さない（例: `eli5`、`usage-guide`）
- 同じ話題の版違いや、組になる図とガイドは同じフォルダに入れる。1 ファイルだけでもフォルダを作る（あとから版が増えてもファイルを移さずに済む）

## メタデータ

各 HTML の先頭 8KB 以内に入れる。索引はここから作るので、欠けていると `npm run index` が警告を出す。

| タグ | 必須 | 内容 |
|---|---|---|
| `<title>` | 必須 | 資料名（日本語可） |
| `<meta name="description">` | 必須 | 1 文の説明 |
| `<meta name="date">` | 必須 | 作成日（`YYYY-MM-DD`） |
| `<meta name="keywords">` | 任意 | 分類タグ、カンマ区切り |
| `<meta name="artifact-url">` | 任意 | claude.ai でも公開している場合の URL |

## 配る

**main に push すると、Cloudflare（Workers Builds）が索引を作り直してデプロイする。** 手元に wrangler も node_modules も要らない。

| Worker | 配るもの | Build command | Deploy command | Build watch paths |
|---|---|---|---|---|
| `artifacts` | `sites/public/` | `npm run index` | `npx wrangler deploy` | `sites/public/*` |
| `artifacts-private` | `sites/private/` | `npm run index` | `npx wrangler deploy --config wrangler.private.jsonc` | `sites/private/*` |

同じリポジトリに Worker を 2 つつなぐ。watch paths を分けてあるので、公開側だけ直したときに非公開側はビルドされない。

各サイトの `index.html` は生成物で、git には入れない（`.gitignore`）。Build command を設定し忘れると、索引だけ無いサイトになる。

手元で見るとき、手元から出すとき:

```bash
npm install              # 最初の 1 回だけ
npm run dev              # http://localhost:8787 で公開サイトを見る
npm run dev:private      # 非公開サイトを見る（Access の確認は手元では掛からない）
npm run deploy           # 緊急時だけ。手元から公開サイトを出す
npm run deploy:private   # 緊急時だけ。手元から非公開サイトを出す
```

手元から出すときは、`npx wrangler whoami` で個人アカウントに入っていることを先に確かめる（会社のアカウントへの誤デプロイを防ぐため）。

資料を消すときは、ファイルを消して push する（Static Assets はデプロイのたびに全体を入れ替える）。

## Cloudflare 側の設定（最初の 1 回）

1. 管理画面 > Workers & Pages > Create でリポジトリ `motty93/artifacts` をつなぎ、Worker 名 `artifacts` で作る。名前は `wrangler.jsonc` の `name` と一致させる（違うとビルドが失敗する）
2. その Worker の Settings > Build に、上の表の Build command・Deploy command・Build watch paths を入れる。本番ブランチは `main`。プレビュービルドは無効にする（`preview_urls` を false にしてあるので URL は作られず、ビルド時間だけ使うため）
3. 同じ手順で Worker `artifacts-private` を作り、Deploy command と watch paths を非公開側の値にする
4. `artifacts-private` > Settings > Access で **All traffic** を保護し、ポリシーで開ける人を決める（`ap.motty93.com` と同じ形）
5. 独自ドメインの DNS レコードと証明書は、最初のデプロイで Cloudflare が作る
6. 非公開サイトを人に渡す前に、ログアウトした状態のブラウザで開き、ログイン画面に移ることを確かめる

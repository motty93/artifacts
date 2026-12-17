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

## 状態を持つページ

ラジオボタンやテキストエリアの値を残したいページは、Worker の API（`/api/state/...`）に保存する。表の形は `schema.sql`、処理は `src/state.ts`。

| 呼び方 | すること | 公開サイト | 非公開サイト |
|---|---|---|---|
| `GET /api/state/<ページ>` | 自分が入れた値を全部読む | できる | できる |
| `GET /api/state/<ページ>?all=1` | 全員ぶんを読む（500 件まで） | できる | できる |
| `PUT /api/state/<ページ>/<項目>` | 値を入れる（本文が値。8KB まで） | **できない** | できる |
| `DELETE /api/state/<ページ>/<項目>` | 値を消す | **できない** | できる |

- 行の持ち主（subject）は、非公開サイトは Cloudflare Access でログインした人のメール、公開サイトは `anon`
- 公開サイトを読み取り専用にしているのは、素通しのまま書き込みを開けると荒らしとスパムが入るため。開けるときは Turnstile とレート制限を先に入れる
- ページ名と項目名に使えるのは英数字と `. _ -` の 64 文字まで
- **ページ名が状態の身元になる。** 保存した値は D1 にあり、資料の HTML とは別物なので、資料を直して出し直しても値は消えない。消えるのは、ページ名を変えたとき（前の名前のまま D1 に残り、届かなくなる）。日付を入れず、版が変わっても変えない名前にする（例: `voxlab-ui-telop-review`）
- 資料を消しても、その行は D1 に残る。消すなら `wrangler d1 execute` で消す。誤って消したときは D1 の Time Travel（30 日前まで戻せる）で戻す
- `HX-Request` 付き（htmx からの呼び出し）なら、そのまま差し込める HTML の断片が返る。それ以外は JSON

### 共通部品とひな形

状態を持つページは `template.html` をコピーして作る。読み込む部品は各サイトの `/lib/` にある。

| 置き場 | 中身 |
|---|---|
| `lib/`（手で書く） | `base.css`（色・活字・フォーム部品）、`state.js`（htmx と Alpine のつなぎ、JS から読み書きする入れ物） |
| `sites/*/lib/`（生成物） | 上の `lib/` と htmx・Alpine を `npm run vendor` が配ったもの。git には入れない |

htmx と Alpine は CDN ではなく同梱する。版は `package.json` で固定され、CDN が応答しなくても資料が開けるため。

役割分担:

- **htmx**: サーバーとのやり取り。`hx-put="/api/state/<ページ>/<項目>"` で保存する
- **Alpine**: 画面の中だけの状態（開閉・タブ・選んだ値の見た目）
- htmx が中身を差し替えたあと、その中の Alpine は初期化されない。`lib/state.js` が `htmx.onLoad` で `Alpine.initTree` を呼んでいる

ラジオは組ごとに `<form>` で囲み、入力欄の `name` は `value` にする（項目名は URL に入っているので、欄の名前は値を運ぶだけ）。テキストエリアは `hx-trigger="keyup changed delay:800ms"` にして、打ち終わりを待ってから送る。

## 呼びすぎと請求を止める

D1 は「返した行」ではなく「読んだ行」で課金される。索引の効かない絞り込みを 1 つ足すだけで、1 回のクエリが全件走査になって請求が膨らむ。歯止めは 4 段構えにしてある。

1. **クエリの形**: 絞り込みは必ず主キーの先頭（`page`、`page + subject`）から。全件走査になる条件を足さない
2. **件数の上限**: 自分のぶん 200 件、全員ぶん 500 件、値 1 つ 8KB、名前 64 文字
3. **1 リクエスト 1 クエリ**: 1 回の呼び出しで D1 を 2 回以上叩かない
4. **レート制限**: 読み取り 60 回/分、書き込み 20 回/分（`wrangler.jsonc` の `ratelimits`）。数えるのは Cloudflare のロケーションごとなので、これだけでは全体の上限にならない

4 を補うため、ゾーン側にも Rate limiting rule を 1 本置く（下の設定手順）。読んだ行が 100 件を超えたときは Worker のログに警告が出るので、Workers のログで索引の効きを確かめられる。

## 配る

**main に push すると、Cloudflare（Workers Builds）が索引を作り直してデプロイする。** 手元に wrangler も node_modules も要らない。

| Worker | 配るもの | Build command | Deploy command | Build watch paths |
|---|---|---|---|---|
| `artifacts` | `sites/public/` | `npm run index` | `npx wrangler deploy` | `sites/public/*` `src/*` `lib/*` `scripts/*` `wrangler.jsonc` `package.json` |
| `artifacts-private` | `sites/private/` | `npm run index` | `npx wrangler deploy --config wrangler.private.jsonc` | `sites/private/*` `src/*` `lib/*` `scripts/*` `wrangler.private.jsonc` `package.json` |

同じリポジトリに Worker を 2 つつなぐ。資料の置き場だけ分けてあるので、公開側の資料を足しても非公開側はビルドされない。Worker のコード（`src/`）と共通部品（`lib/`）は両サイトで共有なので、両方の watch paths に入れる。

各サイトの `index.html` は生成物で、git には入れない（`.gitignore`）。Build command を設定し忘れると、索引だけ無いサイトになる。

手元で見るとき、手元から出すとき:

```bash
npm install              # 最初の 1 回だけ
npm run db:local         # 手元の D1 に表を作る（最初の 1 回。本番には触らない）
npm run typecheck        # 型を確かめる
npm run dev              # http://localhost:8787 で公開サイトを見る
npm run dev:private      # 非公開サイトを見る（手元では Access の確認を切って動かす）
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
5. D1 を 2 つ作り、出てきた `database_id` を wrangler 設定に入れる。公開と非公開で分けているのは、公開 Worker のクエリにミスがあっても非公開の中身を読めないようにするため

   ```bash
   npx wrangler d1 create artifacts-public
   npx wrangler d1 create artifacts-private
   npm run db:remote   # 両方に schema.sql の表を作る
   ```

6. Rate limiting rule を 1 本置く（管理画面 > motty93.com > Security > Rate limiting rules）。`/api/` で始まるパスに、同じ IP から 1 分 120 回を超えたらブロック。Worker 側のレート制限はロケーションごとの数えなので、全体の歯止めはこちらで掛ける
7. 独自ドメインの DNS レコードと証明書は、最初のデプロイで Cloudflare が作る
8. 非公開サイトを人に渡す前に、ログアウトした状態のブラウザで開き、ログイン画面に移ることを確かめる。**Settings > Access は対象を All traffic にする**（Preview URLs のままだと独自ドメインは素通りする）

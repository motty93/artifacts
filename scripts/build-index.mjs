#!/usr/bin/env node
// サイトの索引（index.html）を、置いてある HTML のメタデータから作り直す。
// 索引を手で書くと、資料を足したときに更新されなくなって実態とずれるため、毎回作り直す。
//
//   node scripts/build-index.mjs sites/public 公開の資料
//
// メタデータが欠けている資料は警告に出す（README の「メタデータ」を満たしていない資料）。
import { access, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [dir, siteTitle = "Artifacts"] = process.argv.slice(2);
if (!dir) {
  console.error("使い方: node scripts/build-index.mjs <サイトのフォルダ> [題名]");
  process.exit(1);
}

// メタデータは先頭に入れる決まりなので、頭だけ読む
const HEAD_BYTES = 8192;
const warnings = [];

const pick = (head, re) => {
  const m = re.exec(head);
  return m ? m[1].trim() : "";
};

const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// そのまま開ける 1 枚になっているかを見る。Artifact 用に書いた断片をそのまま置くと、
// doctype と charset が無くて文字化けし、スタイルも崩れる（2026-12-16 に実際に起きた）
async function checkPage(base, href, html) {
  if (!/<!doctype/i.test(html)) warnings.push(`${href}: <!doctype html> が無い（スタイルが崩れる）`);
  if (!/<meta\s+charset/i.test(html)) warnings.push(`${href}: <meta charset="utf-8"> が無い（文字化けする）`);

  // サイトの中に無い絶対パスを参照していないか（別のサイトから保存した HTML によくある）
  const refs = new Set();
  for (const m of html.matchAll(/(?:href|src)=["'](\/[^"'#?]+)/g)) refs.add(m[1]);
  const missing = [];
  for (const ref of refs) {
    try {
      await access(join(base, ref.slice(1)));
    } catch {
      missing.push(ref);
    }
  }
  if (missing.length) {
    warnings.push(`${href}: このサイトに無いファイルを ${missing.length} 件参照している（例: ${missing[0]}）`);
  }
}

async function collect(base) {
  const items = [];
  const entries = await readdir(base, { withFileTypes: true });
  for (const topic of entries) {
    if (!topic.isDirectory() || topic.name.startsWith(".")) continue;
    for (const file of await readdir(join(base, topic.name), { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(".html")) continue;
      const path = join(base, topic.name, file.name);
      const head = (await readFile(path, "utf8")).slice(0, HEAD_BYTES);
      const item = {
        topic: topic.name,
        // 拡張子なしで貼る。.html 付きの URL は 307 で拡張子なしへ飛ばされるため、1 往復ぶん無駄になる
        href: `${topic.name}/${file.name.replace(/\.html$/, "")}`,
        title: pick(head, /<title>([\s\S]*?)<\/title>/i),
        description: pick(head, /<meta\s+name=["']description["'][^>]*content=["']([\s\S]*?)["']/i),
        date: pick(head, /<meta\s+name=["']date["'][^>]*content=["']([^"']*)["']/i),
        keywords: pick(head, /<meta\s+name=["']keywords["'][^>]*content=["']([^"']*)["']/i),
      };
      for (const key of ["title", "description", "date"]) {
        if (!item[key]) warnings.push(`${item.href}: ${key} が無い`);
      }
      await checkPage(base, item.href, await readFile(path, "utf8"));
      item.title ||= file.name;
      items.push(item);
    }
  }
  return items;
}

function render(items) {
  const topics = [...new Set(items.map((i) => i.topic))].sort();
  const sections = topics
    .map((topic) => {
      const rows = items
        .filter((i) => i.topic === topic)
        .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title))
        .map(
          (i) => `        <li>
          <a href="${esc(i.href)}">${esc(i.title)}</a>
          ${i.date ? `<time datetime="${esc(i.date)}">${esc(i.date)}</time>` : ""}
          ${i.description ? `<p>${esc(i.description)}</p>` : ""}
          ${i.keywords ? `<p class="tags">${esc(i.keywords.split(",").map((t) => t.trim()).join(" / "))}</p>` : ""}
        </li>`,
        )
        .join("\n");
      return `      <section>
        <h2>${esc(topic)}</h2>
        <ul>
${rows}
        </ul>
      </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(siteTitle)}</title>
<meta name="description" content="${esc(siteTitle)}の索引">
<meta name="robots" content="noindex">
<style>
  :root { --bg: #fff; --fg: #1a1a1a; --sub: #666; --line: #e5e5e5; --link: #0b5fff; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #16181c; --fg: #e8e8e8; --sub: #9aa0a6; --line: #2c2f35; --link: #7fb0ff; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 3rem 1.25rem 5rem; background: var(--bg); color: var(--fg);
    font-family: system-ui, -apple-system, "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif;
    line-height: 1.7; }
  main { max-width: 44rem; margin: 0 auto; }
  h1 { font-size: 1.5rem; margin: 0 0 2.5rem; letter-spacing: .01em; }
  h2 { font-size: .8rem; font-weight: 600; color: var(--sub); text-transform: uppercase;
    letter-spacing: .08em; margin: 2.5rem 0 .75rem; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: .9rem 0; border-top: 1px solid var(--line); }
  a { color: var(--link); text-decoration: none; font-weight: 600; }
  a:hover { text-decoration: underline; }
  time { display: inline-block; margin-left: .6rem; font-size: .8rem; color: var(--sub);
    font-variant-numeric: tabular-nums; }
  p { margin: .3rem 0 0; color: var(--sub); font-size: .9rem; }
  .tags { font-size: .78rem; opacity: .8; }
  .empty { color: var(--sub); }
</style>
</head>
<body>
  <main>
    <h1>${esc(siteTitle)}</h1>
${items.length ? sections : '    <p class="empty">まだ資料がありません。</p>'}
  </main>
</body>
</html>
`;
}

const items = await collect(dir);
await writeFile(join(dir, "index.html"), render(items), "utf8");
console.log(`${dir}/index.html: 資料 ${items.length} 件`);
for (const w of warnings) console.warn(`  ! ${w}`);

// 資料のページが持つ状態（ラジオボタンの選択、テキストエリアのメモなど）を D1 に読み書きする。
//
// 請求が膨らむ原因は、索引の無い列で絞り込んで全件走査すること（D1 は返した行ではなく
// 読んだ行で課金される）。そのため、ここで投げるクエリは必ず主キーの先頭（page, subject）で
// 絞り、LIMIT を付ける。1 リクエストで投げるクエリは 1 本だけにする。
import type { Limiter } from "./ratelimit";

export interface StateEnv {
  DB: D1Database;
  READ_LIMITER: Limiter;
  WRITE_LIMITER: Limiter;
  /** "true" のときだけ書き込みを許す。公開サイトは既定で読み取りだけ */
  ALLOW_WRITE?: string;
}

/** ページ名・項目名に使える形。パスに入るので記号を絞る */
const NAME = /^[A-Za-z0-9._-]{1,64}$/;
/** 1 つの値の上限。資料のメモ用なので 8KB で足りる */
const MAX_VALUE_BYTES = 8192;
/** 1 人ぶんの読み出し上限 */
const MINE_LIMIT = 200;
/** 全員ぶんの読み出し上限 */
const ALL_LIMIT = 500;
/** これを超えて行を読んだら、索引が効いていない疑いがあるので記録する */
const ROWS_READ_WARN = 100;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const html = (body: string, status = 200): Response =>
  new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });

const escape = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** htmx からの呼び出しか。そのまま差し込める HTML の断片を返す */
const fromHtmx = (request: Request): boolean => request.headers.get("HX-Request") === "true";

/** htmx には断片、それ以外には JSON を返す */
const reply = (request: Request, body: unknown, fragment: string, status = 200): Response =>
  fromHtmx(request) ? html(fragment, status) : json(body, status);

const fail = (request: Request, message: string, status: number): Response =>
  reply(request, { error: message }, `<span class="status" data-state="ng">${escape(message)}</span>`, status);

/**
 * 送られてきた値を取り出す。htmx はフォームの形で送るので、`value` という名前の欄か、
 * 無ければ最初の欄を使う（入力欄の name は URL に入っている項目名と重ならなくてよい）。
 */
async function readValue(request: Request): Promise<string> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    const form = await request.formData();
    const picked = form.get("value") ?? [...form.values()][0];
    return typeof picked === "string" ? picked : "";
  }
  return request.text();
}

function note(label: string, meta?: { rows_read?: number; rows_written?: number }): void {
  if ((meta?.rows_read ?? 0) > ROWS_READ_WARN) {
    console.warn(`${label}: 行を ${meta?.rows_read} 件読んだ。索引が効いているか確かめること`);
  }
}

/**
 * /api/state/<page> と /api/state/<page>/<key> を処理する。
 * subject は行の持ち主（非公開サイトはログインした人のメール、公開サイトは anon）。
 */
export async function handleState(request: Request, env: StateEnv, url: URL, subject: string): Promise<Response> {
  const parts = url.pathname.replace(/^\/api\/state\/?/, "").split("/").filter(Boolean);
  const [page, key] = parts;
  if (parts.length < 1 || parts.length > 2) return fail(request, "パスの形が違う", 404);
  if (!NAME.test(page) || (key !== undefined && !NAME.test(key))) return fail(request, "名前に使えない文字がある", 400);

  if (request.method === "GET") {
    if (key !== undefined) return fail(request, "GET はページ単位で呼ぶ", 404);
    const limited = await env.READ_LIMITER.limit({ key: `${subject}:${page}` });
    if (!limited.success) return tooMany(request);

    if (url.searchParams.get("all") === "1") {
      const result = await env.DB.prepare("SELECT subject, key, value, updated_at FROM state WHERE page = ? LIMIT ?")
        .bind(page, ALL_LIMIT)
        .all<Row>();
      note(`state all ${page}`, result.meta);
      return reply(request, { items: result.results }, listFragment(result.results));
    }

    const result = await env.DB.prepare(
      "SELECT key, value, updated_at FROM state WHERE page = ? AND subject = ? LIMIT ?",
    )
      .bind(page, subject, MINE_LIMIT)
      .all<Row>();
    note(`state mine ${page}`, result.meta);
    return reply(request, { items: result.results }, listFragment(result.results));
  }

  if (request.method === "PUT" || request.method === "DELETE") {
    if (env.ALLOW_WRITE !== "true") return fail(request, "このサイトは読み取り専用", 403);
    if (key === undefined) return fail(request, "書き込みは項目を指定する", 404);
    const limited = await env.WRITE_LIMITER.limit({ key: `${subject}:${page}` });
    if (!limited.success) return tooMany(request);

    if (request.method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM state WHERE page = ? AND subject = ? AND key = ?")
        .bind(page, subject, key)
        .run();
      note(`state delete ${page}`, result.meta);
      return reply(request, { ok: true }, '<span class="status" data-state="ok">消しました</span>');
    }

    const value = await readValue(request);
    if (new TextEncoder().encode(value).length > MAX_VALUE_BYTES) {
      return fail(request, `値は ${MAX_VALUE_BYTES} バイトまで`, 413);
    }
    const result = await env.DB.prepare(
      `INSERT INTO state (page, subject, key, value, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT (page, subject, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
      .bind(page, subject, key, value)
      .run();
    note(`state put ${page}`, result.meta);
    return reply(request, { ok: true }, '<span class="status" data-state="ok">保存しました</span>');
  }

  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, PUT, DELETE" } });
}

const tooMany = (request: Request): Response =>
  fail(request, "短い間に呼びすぎ。少し待って試すこと", 429);

interface Row {
  subject?: string;
  key: string;
  value: string;
  updated_at: string;
}

/** htmx が差し込む一覧。見た目は資料の側の CSS に任せる */
const listFragment = (rows: Row[]): string =>
  rows.length
    ? `<ul class="state-list">${rows
        .map(
          (r) =>
            `<li data-key="${escape(r.key)}">${r.subject ? `<span class="who">${escape(r.subject)}</span>` : ""}` +
            `<span class="val">${escape(r.value)}</span><time>${escape(r.updated_at)}</time></li>`,
        )
        .join("")}</ul>`
    : '<p class="status">まだ入っていません</p>';

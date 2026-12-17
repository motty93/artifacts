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
  if (parts.length < 1 || parts.length > 2) return json({ error: "パスの形が違う" }, 404);
  if (!NAME.test(page) || (key !== undefined && !NAME.test(key))) return json({ error: "名前に使えない文字がある" }, 400);

  if (request.method === "GET") {
    if (key !== undefined) return json({ error: "GET はページ単位で呼ぶ" }, 404);
    const limited = await env.READ_LIMITER.limit({ key: `${subject}:${page}` });
    if (!limited.success) return tooMany();

    if (url.searchParams.get("all") === "1") {
      const result = await env.DB.prepare("SELECT subject, key, value, updated_at FROM state WHERE page = ? LIMIT ?")
        .bind(page, ALL_LIMIT)
        .all();
      note(`state all ${page}`, result.meta);
      return json({ items: result.results });
    }

    const result = await env.DB.prepare(
      "SELECT key, value, updated_at FROM state WHERE page = ? AND subject = ? LIMIT ?",
    )
      .bind(page, subject, MINE_LIMIT)
      .all();
    note(`state mine ${page}`, result.meta);
    return json({ items: result.results });
  }

  if (request.method === "PUT" || request.method === "DELETE") {
    if (env.ALLOW_WRITE !== "true") return json({ error: "このサイトは読み取り専用" }, 403);
    if (key === undefined) return json({ error: "書き込みは項目を指定する" }, 404);
    const limited = await env.WRITE_LIMITER.limit({ key: `${subject}:${page}` });
    if (!limited.success) return tooMany();

    if (request.method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM state WHERE page = ? AND subject = ? AND key = ?")
        .bind(page, subject, key)
        .run();
      note(`state delete ${page}`, result.meta);
      return json({ ok: true });
    }

    const value = await request.text();
    if (new TextEncoder().encode(value).length > MAX_VALUE_BYTES) {
      return json({ error: `値は ${MAX_VALUE_BYTES} バイトまで` }, 413);
    }
    const result = await env.DB.prepare(
      `INSERT INTO state (page, subject, key, value, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT (page, subject, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
      .bind(page, subject, key, value)
      .run();
    note(`state put ${page}`, result.meta);
    return json({ ok: true });
  }

  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, PUT, DELETE" } });
}

const tooMany = (): Response =>
  json({ error: "短い間に呼びすぎ。少し待って試すこと" }, 429);

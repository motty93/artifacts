// 資料を配る Worker。/api/* だけ自分で処理し、それ以外は静的ファイル（sites/<公開|非公開>/）に流す。
// 公開サイトと非公開サイトで同じコードを使い、違いは wrangler の vars で切り替える。
import { type AccessEnv, checkAccess } from "./access";
import { type StateEnv, handleState } from "./state";

export interface Env extends AccessEnv, StateEnv {
  ASSETS: Fetcher;
  /** "true" のとき、すべてのリクエストで Cloudflare Access の印を確かめる（非公開サイト） */
  REQUIRE_ACCESS?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let subject = "anon";

    if (env.REQUIRE_ACCESS === "true") {
      // 静的ファイルも含めて全部で確かめる。管理画面で Access が外れていても、ここで止まる
      const { denied, email } = await checkAccess(request, env);
      if (denied) return denied;
      if (email) subject = email;
    }

    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/state")) {
      try {
        return await handleState(request, env, url, subject);
      } catch (e) {
        // 中の事情（SQL の文面など）は返さない。詳しくは Workers のログで見る
        console.error("state", e);
        return new Response('{"error":"保存先で問題が起きた"}', {
          status: 500,
          headers: { "content-type": "application/json; charset=utf-8" },
        });
      }
    }
    if (url.pathname.startsWith("/api/")) return new Response("Not Found", { status: 404 });

    return env.ASSETS.fetch(request);
  },
};

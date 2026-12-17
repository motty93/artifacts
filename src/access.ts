// Cloudflare Access（ログインでの閲覧制限）を通ってきたリクエストかを、Worker の側でも確かめる。
//
// Access は Worker の手前でログインさせ、通したリクエストに署名付きの印（JWT）を付ける。
// 管理画面の設定を誤って Access が外れても誰でも読める状態にならないよう、
// 印が無い・偽物・設定が空のときは、ここで必ず止める。
// （2026-12-15 に実際、対象が Preview URLs のままで独自ドメインが素通りしていた）
import { createRemoteJWKSet, jwtVerify } from "jose";

export interface AccessEnv {
  /** Zero Trust のチームのドメイン。例: rdwbocungelt5.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** Access のアプリケーションごとの識別子（Application Audience (AUD) Tag）。秘密の値ではない */
  ACCESS_AUD?: string;
}

export interface AccessResult {
  /** 止めるときに返すレスポンス。通ったときは undefined */
  denied?: Response;
  /** ログインした人のメールアドレス。保存した行の持ち主になる */
  email?: string;
}

// 署名の検証に使う公開鍵は Access から取り、Worker が生きている間は使い回す
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

const deny = (reason: string): Response =>
  new Response(`Forbidden: ${reason}`, { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function checkAccess(request: Request, env: AccessEnv): Promise<AccessResult> {
  const teamDomain = env.ACCESS_TEAM_DOMAIN;
  const audience = env.ACCESS_AUD;
  // 設定が空なら通さない。設定し忘れを「誰でも読める」で済ませないため
  if (!teamDomain || !audience) return { denied: deny("Access の設定が入っていない") };

  const token =
    request.headers.get("Cf-Access-Jwt-Assertion") ??
    /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get("Cookie") ?? "")?.[1];
  if (!token) return { denied: deny("Access の印が無い") };

  const issuer = `https://${teamDomain}`;
  let keys = keySets.get(teamDomain);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    keySets.set(teamDomain, keys);
  }

  try {
    const { payload } = await jwtVerify(token, keys, { issuer, audience });
    const email = typeof payload.email === "string" ? payload.email : undefined;
    return { email };
  } catch {
    return { denied: deny("Access の印を確かめられない") };
  }
}

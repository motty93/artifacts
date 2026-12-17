// Workers の Rate Limiting バインディング（GA）の型。
// 数え方は Cloudflare のロケーションごとなので、全体の上限としては目安になる。
// 別のロケーションからまとめて叩かれる分は、ゾーンの Rate limiting rules で止める（README）。
export interface Limiter {
  limit(options: { key: string; delta?: number }): Promise<{ success: boolean }>;
}

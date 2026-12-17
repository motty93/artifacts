// 資料のページが状態を持つための土台。
//
// 役割分担:
//   htmx   サーバーとのやり取り（hx-put で保存、hx-get で読み出し）
//   Alpine 画面の中だけの状態（開閉、タブ、選んだ値の見た目）
// 混ぜると、どちらのイベントで動いているのか追えなくなるので、この線は越えない。
//
// 保存先の API は README の「状態を持つページ」。HX-Request 付きで呼ぶと、
// htmx がそのまま差し込める HTML の断片が返る。

// htmx が中身を差し替えたあと、その中の Alpine は初期化されない。ここで初期化する
document.addEventListener("DOMContentLoaded", () => {
  if (window.htmx) {
    window.htmx.onLoad((target) => window.Alpine?.initTree(target));
  }
});

// JS から読み書きしたいときの入れ物。<div x-data="pageState('ページ名')"> で使う
document.addEventListener("alpine:init", () => {
  window.Alpine.data("pageState", (page) => ({
    /** 項目名 → 保存してある値 */
    values: {},
    /** 直近の結果。"" / "保存しました" / エラーの文 */
    status: "",
    loading: true,

    async init() {
      try {
        const res = await fetch(`/api/state/${page}`, { headers: { accept: "application/json" } });
        if (!res.ok) throw new Error(String(res.status));
        const body = await res.json();
        for (const item of body.items ?? []) this.values[item.key] = item.value;
      } catch (e) {
        this.status = `読み出せなかった（${e.message}）`;
      } finally {
        this.loading = false;
      }
    },

    async save(key, value) {
      this.values[key] = value;
      try {
        const res = await fetch(`/api/state/${page}/${key}`, {
          method: "PUT",
          headers: { "content-type": "text/plain; charset=utf-8" },
          body: String(value),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? String(res.status));
        this.status = "保存しました";
      } catch (e) {
        this.status = `保存できなかった（${e.message}）`;
      }
    },
  }));
});

#!/usr/bin/env node
// 共通部品（lib/）と htmx・Alpine を、各サイトの lib/ に配る。
//
// 同梱するのは、CDN が応答しなくても資料が開けるようにするためと、
// 資料ごとに版がずれないようにするため。版は package.json で決まる。
// 配った先（sites/*/lib/）は生成物なので git には入れない。
import { cp, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

const SITES = ["sites/public", "sites/private"];
const VENDOR = [
  ["node_modules/htmx.org/dist/htmx.min.js", "vendor/htmx.min.js"],
  ["node_modules/alpinejs/dist/cdn.min.js", "vendor/alpine.min.js"],
];

for (const site of SITES) {
  const dest = join(site, "lib");
  await rm(dest, { recursive: true, force: true });
  await mkdir(join(dest, "vendor"), { recursive: true });

  for (const name of await readdir("lib")) {
    await cp(join("lib", name), join(dest, name), { recursive: true });
  }
  for (const [from, to] of VENDOR) {
    await cp(from, join(dest, to));
  }
  console.log(`${dest}: 共通部品と htmx・Alpine を配った`);
}

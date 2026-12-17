-- 資料のページが持つ状態を入れる表。ページを足してもこの形は変えない。
--
-- 主キーは (page, subject, key) の順。読み出しは必ずこの先頭から絞るので、
-- 「自分の分」（page, subject）も「全員の分」（page）も索引だけで足りる。
-- 索引の効かない絞り込みを足すと、D1 は走査した行ぶん課金されるので足さない。
CREATE TABLE IF NOT EXISTS state (
  page       TEXT NOT NULL,
  subject    TEXT NOT NULL,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (page, subject, key)
);

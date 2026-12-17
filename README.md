# 行きたい場所マップ

個人の行きたい場所（サウナ・趣味）を日本地図で見る静的アプリです。GitHub Pages で公開しています。

開き方: `https://yamashita0330.github.io/sauna-atlas/`

ホーム画面のアイコンは Safari と保存場所が別です。アイコンを開き、錠から `#key=` のついたリンクを一度貼ると、その後の起動でもチェックできます。

訪問チェックは、これまでと同じ URL フラグメント `#key=` があるときだけ有効です。キーはリポジトリに置きません。チェックの読み書きは従来どおり Edge Function `sauna-visits-personal-api` 経由で、テーブル `sauna_visits` の `visited` だけを更新します。

## ピンを足す

`data/places.json` の配列の末尾に 1 件追加します。

```json
{
  "id": "p44",
  "name": "施設名",
  "category": "サウナ",
  "prefecture": "徳島県",
  "lat": 34.07,
  "lng": 134.55,
  "note": "徳島県徳島市○○1-2-3。",
  "url": "https://example.com/",
  "moreUrls": ["https://www.instagram.com/p/xxxxxxxx/"]
}
```

- `category` はデータ用です（`サウナ` / `スポーツ` / `グルメ`）。画面の絞り込みには出しません
- `note` に市区町村と番地を書くと、ピンのカードにその一文が出ます
- `url` が公式サイトなら「公式サイト」、Instagram や YouTube なら「元のページ」になります。`moreUrls` は「紹介投稿」です
- `name` が訪問チェックの識別子です。名前を変えると、別の訪問記録になります
- `#key=` 付きで開いて「行った」にすると、その施設の行が `sauna_visits` になければ作られます

受賞一覧は `data/awards.json`、県の形は `data/prefectures.json` です。

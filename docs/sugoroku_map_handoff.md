# 全体マップの分担

## 全体マップ担当が編集するファイル

- `sugoroku_map.html` — マップ画面のHTML
- `src/scss/sugoroku_map.scss` — マップ専用のSass
- `assets/js/sugoroku_map.js` — マップ描画・タップ時の説明など
- `assets/images/sugoroku_map_*.webp` または `.svg` — 追加素材の名前にこの接頭辞を使用

`src/scss/sugoroku_map.css` は生成物。Sassを編集して `npm run build:sugoroku-map` で更新し、Sassと生成CSSを一緒にコミットします。`npm run dev` は両方のSassを監視します。起動中の場合は一度再起動してください。

この担当範囲なら `sugoroku.html`、`assets/js/sugoroku.js`、`src/scss/_sugoroku.scss`、共通の `style.scss` / `style.css` を編集せずに制作できます。変更した担当ファイルを指定してステージしてください。共通CSSの再生成だけを理由に、別担当の変更をまとめてステージする必要はありません。

## 動作確認

`http://localhost:4173/sugoroku_map.html` を直接開いてデザインを確認できます。

現在地との連携は `sugoroku.html` の「全体を見る」から確認してください。マップは別のHTMLとしてダイアログ内に表示されるので、閉じてもゲームの現在地やサイコロ数は維持されます。

## データの受け渡し

マップを開くと、親ページから `postMessage` で以下の形式の情報が届きます。受信・送信元の確認は `sugoroku_map.js` に実装済みです。担当者は同ファイルの `renderMap(state)` 内に描画処理を追加してください。

```js
{
  type: "sugoroku:map-state",
  state: {
    position: 5,
    isPreview: true,
    tiles: [
      { number: 0, type: "normal", label: "スタート", symbol: "" },
      { number: 1, type: "normal", label: "通常のマス", symbol: "" }
      // 以下、各マスが続く
    ]
  }
}
```

- `position` — 現在地。0がスタート。
- `tiles` — マス番号順の表示データ。
- `type` — `normal` / `reset` / `back` / `forward` / `again` / `mission`。
- `isPreview` — マップの配置は確認用の仮コースです。すごろく本体ではスタートを除く45マス目（`number: 45`）をゴールとして扱います。0〜45の46要素を送信し、現在地が先へ進んだ場合は表示データも延長します。

現在地やサイコロ数の変更は、すごろく本体担当の範囲です。マップ側は受け取った情報を表示します。

「すごろくに戻る」の処理も接続済みです。単独で開いた場合はすごろくへ移動し、ゲーム内から開いた場合はマップを閉じます。

## 色と世界観

- 通常・ミッション — `#E9B8FD`。ミッションには「！」を付ける。
- 最初にもどる — `#B8BCFD`
- もどる — `#FDB8BA`
- 進む — `#BEFDB8`
- もう一度 — `#FDECB8`
- 背景 — 黄色、リボンと雲。マスはぷっくりタイル、コースはゆるく蛇行する方向。

## チームに渡す前

この分離作業を先にコミット・共有し、担当者はその変更を取り込んでから作業を始めてください。全体マップを直接手渡す場合も、上記3つの元ファイルと生成した専用CSS・追加画像をまとめて渡せます。

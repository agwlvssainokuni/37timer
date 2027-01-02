# CLOVER 37

タイマーのおまけとして作った、フライトシューティングゲームです。全3ミッションで、キーボードとタッチの両方で操作できます。

## 開発

コマンドは、リポジトリの一番上のフォルダで実行します。

```sh
npm run dev     # http://localhost:5173/flight.html で開く
npm run build   # dist/flight.html にビルド
```

ビルドすると、JavaScriptとCSSを埋め込んだ `flight.html` 1ファイルになります。モデル・地形・効果音・音楽はすべてコードで作るため、画像や音声のファイルはありません。

## 構成

| 場所 | 内容 |
|---|---|
| `flight.html` | 画面の部品（メニュー、タッチ操作のボタン） |
| `src/main.ts` | 場面の切り替えと、毎フレームの処理 |
| `src/sim/` | ゲームの計算。画面に依存せず、Node.jsだけでも動く |
| `src/sim/missions.ts` | 各ミッションの地形、敵の出現、通信文 |
| `src/render/` | 3Dの描画（[three.js](https://threejs.org/)） |
| `src/hud.ts` | 照準、レーダーなどの計器表示 |
| `src/input.ts` | キーボードとタッチの入力 |
| `src/sound.ts` | 効果音と音楽の合成 |
| `src/menu.ts` / `src/save.ts` | メニューと通信文 / 設定と最高得点の保存 |

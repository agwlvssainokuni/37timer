# LAST 37

タイマーのおまけとして作った、バトルロイヤル形式の一人称シューティングゲームです。37人（プレイヤー1人と、コンピューターが動かす36人）が四つ葉の形の島に降り、最後の1人になるまで戦います。キーボードとマウス、タッチの両方で操作できます。通信対戦はありません。

## 開発

コマンドは、リポジトリの一番上のフォルダで実行します。

```sh
npm run dev     # http://localhost:5173/royale.html で開く
npm run build   # dist/royale.html にビルド
```

ビルドすると、JavaScriptとCSSを埋め込んだ `royale.html` 1ファイルになります。島・建物・人物・効果音・音楽はすべてコードで作るため、画像や音声のファイルはありません。

## 構成

| 場所 | 内容 |
|---|---|
| `royale.html` | 画面の部品（メニュー、体力と武器の表示、タッチ操作のボタン） |
| `src/main.ts` | 場面の切り替えと、毎フレームの処理 |
| `src/sim/` | ゲームの計算。画面に依存せず、Node.jsだけでも動く |
| `src/sim/world.ts` | 対戦の進行（降下、弾、品物、安全地帯、難しさの調整値） |
| `src/sim/brain.ts` | 敵の考え方（探索、戦闘、隠れる、移動） |
| `src/sim/items.ts` | 武器・防具・回復アイテムの性能と、出やすさ |
| `src/sim/map.ts` / `terrain.ts` / `buildings.ts` | 島の配置 / 地形 / 建物の間取り |
| `src/render/` | 3Dの描画（[three.js](https://threejs.org/)） |
| `src/hud.ts` / `src/status.ts` | 照準と地図 / 体力、武器、お知らせ |
| `src/input.ts` / `src/assist.ts` | 入力 / タッチ操作のための狙いの補助と自動射撃 |
| `src/sound.ts` | 効果音と音楽の合成 |
| `src/menu.ts` / `src/save.ts` | メニューと結果 / 設定と記録の保存 |

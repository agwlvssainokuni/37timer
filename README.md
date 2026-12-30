# 🍀37🍀 タイマー

[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)

生年月日を入力すると、37歳の誕生日までの日数（過ぎていれば、過ぎてからの日数）を日めくりカレンダー風に表示します。

**公開ページ**: <https://noragw.github.io/>

- URL に年齢を付けると、37歳以外も計算できます（例: <https://noragw.github.io/40>）。
- 配色は、端末のライト／ダーク設定に合わせて切り替わります。
- 何か隠れているかもしれません。

## 開発

Node.js 20.19 以上の 20 系、または 22.12 以上が必要です。

```sh
npm ci          # 依存ライブラリのインストール
npm run dev     # 開発サーバー
npm run lint    # 静的解析
npm run build   # dist/ にビルド
```

フッターの著作権者名は、`.env` の `VITE_COPYRIGHT_HOLDER` で変更できます。

## デプロイ

`<アカウント>/<アカウント>.github.io` リポジトリの `gh-pages` ブランチに公開します。

```sh
npm run build
GITHUB_ACCOUNT=<アカウント> npm run deploy
```

`/40` などを直接開けるように、ビルド時に `index.html` を `404.html` としてもコピーしています。

## 画像の出典

[いらすとや](https://www.irasutoya.com/)（詳細は [`public/imagesource.txt`](public/imagesource.txt)）

## ライセンス

[Apache License 2.0](LICENSE)

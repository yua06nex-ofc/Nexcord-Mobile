# Nexcord Mobile の開発に参加する

Nexcord Mobile は、日本語で使う人のための Discord クライアント Mod です。画面に出る文字・コードのコメント・Issue のやりとりは日本語で書いてください。

## 用意するもの

- Node.js 22 以上
- `NexcordTweak` を組み立てる場合は macOS と [Theos](https://theos.dev)（GitHub Actions でも組み立てられます）

```sh
npm install
npm run build              # dist/nexcord.js
npm test                   # テスト（node:test）
npm run typecheck          # 型の検査
npm run typecheck:scripts  # スクリプトとテストの型の検査
npm run check:forbidden    # 入れてはいけないものが入っていないかの検査
```

## 書き方の決まり

- ファイルの頭に、次の著作権表示を付けます。

  ```ts
  /*
   * Nexcord Mobile, the iOS version of Nexcord
   * Copyright (c) 2026 Axiethic Ltd NEX
   * SPDX-License-Identifier: GPL-3.0-or-later
   */
  ```

- 改行は LF にします。
- 画面の文字とコメントは日本語にします。コードの名前は英語のままで構いません。
- Discord の部品を差し替えるときは、元の部品を必ず呼びます（React のフックの数が変わると落ちるため）。
- `nexcord.js` は Hermes で動きます。ループの中で関数を作らないでください（`scripts/loopClosures.mjs` で検査します）。
- 電池を使いすぎないよう、時間ごとの見張り（`setInterval` での確かめ）は避け、ストアの変化や画面の出来事で動かします。
- API キー・トークン・パスワードをコードやテストに書かないでください。テストにも、トークンの形をした文字列を入れないでください。

## 入れてはいけないもの

- Discord の IPA・本体のバイナリ・Discord から取り出したファイル
- 署名用の証明書・プロビジョニングプロファイル・秘密鍵

`npm run check:forbidden` と `.gitignore` で防いでいますが、変更を送る前にも確かめてください。

## リリース

`package.json` の `version` を上げてコミットし、`v0.0.xx` のタグを付けて送ると、GitHub Actions が部品を組み立ててリリースを作ります。リリースノートは日本語で書き、最後に「© 2026 Axiethic Ltd NEX」を付けます。

`nexcord.js` だけの変更は、次に開いたときに iPhone へ届きます。`NexcordTweak` や起動画面の変更は、IPA を組み立て直して入れ直す必要があります。

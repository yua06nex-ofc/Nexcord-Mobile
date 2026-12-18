<p align="center">
  <img src="assets/brand/nexcord-logo.png" width="200" alt="Nexcord">
</p>

# Nexcord Mobile

Axiethic Ltd NEX が開発する、日本語ファーストの Discord クライアント Mod [Nexcord](https://github.com/yjpwk/Nexcord) の iOS 版です。

> **開発中です。** まだ動く版はありません。

## 構成

| 部分 | 場所 | 中身 |
|---|---|---|
| `nexcord.js` | `src/js` | Discord の JS より先に読み込まれる本体。プラグイン基盤、日本語 UI、各プラグイン |
| `NexcordTweak` | `tweak` | Discord に `nexcord.js` を読み込ませる iOS 側の部品（Logos/Objective-C）。起動動画、セーフモード、ネイティブ機能も担当する |

## このリポジトリに含まれないもの

- Discord の IPA や本体のバイナリ（Discord Inc. の著作物です）
- 署名用の証明書やプロビジョニングプロファイル

配布するのは `nexcord.js` と `NexcordTweak` だけです。IPA は、利用者が手元で組み立てて自分で署名します。

## ビルド

```sh
npm install
npm run build        # dist/nexcord.js
```

`NexcordTweak` は [Theos](https://theos.dev) でビルドします。GitHub Actions の macOS ランナーで自動的に作られます（`.github/workflows/ci.yml`）。`v*` のタグを付けると、リリースに次のものが載ります。

- `nexcord.js`
- `NexcordTweak.dylib`
- `NexcordResources.bundle.zip`
- `.deb`

## IPA の組み立て（Windows でも可）

復号済みの Discord の IPA を自分で用意して、次を実行します。Node.js 22 以上が要ります。

```sh
npm install
npm run ipa -- inspect Discord.ipa                    # 使う前の確認（読むだけで、何も実行しない）
npm run ipa -- build Discord.ipa --out Nexcord.ipa    # 最新リリースの部品を組み込む
```

`inspect` が確かめること：
- バンドル ID
- バージョン
- 復号されているか
- 実行ファイルに余計な dylib が足されていないか
- 怪しい同梱物がないか

問題が見つかった場合、`build` は止まります。

`build` でやること：
- 実行ファイルに `NexcordTweak.dylib` の読み込みを足す
- `NexcordResources.bundle` を入れる
- 拡張機能を外す（無料の Apple ID のため）
- 名前を「Nexcord」にする
- アイコンを差し替える

署名はしません。出来上がった `Nexcord.ipa` は、iPhone を USB でつないで [iloader](https://github.com/nab138/iloader) の「IPA を入れる」操作で入れてください（LocalDevVPN が 2026 年 12 月に App Store から消えたため、SideStore は使っていません）。無料の Apple ID では 7 日ごとに入れ直しが必要です。

## 使い方

- iPhone を少し長めに振ると、復旧メニューが開きます。セーフモードでの再起動と、`nexcord.js` の取り直しができます。
- 起動直後に落ちることが 3 回続いた場合、次の起動は自動的にセーフモード（Nexcord なしの Discord）になります。

## 注意

- Discord の利用規約は、公式クライアントの改変を認めていません。アカウントが停止される可能性があるので、自己責任で使ってください。
- Nexcord は Discord Inc. とは関係ありません。

## ライセンス

[GPL-3.0-or-later](LICENSE)。Kettu（BSD-3-Clause）を参考にしたり取り込んだりした部分は、元の著作権表示を残します。

## 著作権

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/axiethic-logo-on-dark.png">
    <img src="assets/brand/axiethic-logo-on-light.png" height="34" alt="Axiethic">
  </picture>
  &emsp;&emsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/nex-logo-on-dark.png">
    <img src="assets/brand/nex-logo-on-light.png" height="30" alt="NEX">
  </picture>
</p>

Copyright © 2026 Axiethic Ltd NEX

Nexcord Mobile は、Axiethic Ltd（本社：イギリス）のデベロッパーチーム NEX が開発しています。2026 年 12 月 17 日のイギリスでの法人登記にともない、社名は Nexus Inc. から Axiethic Ltd に変わりました。NEX の名前は変わりません。

- ソースコードは [GPL-3.0-or-later](LICENSE) で公開しています。
- `assets/brand` にある Nexcord・Axiethic・NEX のロゴは Axiethic Ltd のもので、GPL の許諾には含まれません。
- Discord は Discord Inc. の商標です。

詳しくは [NOTICE](NOTICE) を見てください。

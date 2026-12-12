# Nexcord Mobile

Nexus Inc. NEX が開発する、日本語ファーストの Discord クライアント Mod [Nexcord](https://github.com/yjpwk/Nexcord) の iOS 版です。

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

`NexcordTweak` は [Theos](https://theos.dev) でビルドします。GitHub Actions の macOS ランナーで自動的に作られます（`.github/workflows/ci.yml`）。

## 注意

- Discord の利用規約は、公式クライアントの改変を認めていません。アカウントが停止される可能性があるので、自己責任で使ってください。
- Nexcord は Discord Inc. とは関係ありません。

## ライセンス

[GPL-3.0-or-later](LICENSE)。Kettu（BSD-3-Clause）を参考にしたり取り込んだりした部分は、元の著作権表示を残します。

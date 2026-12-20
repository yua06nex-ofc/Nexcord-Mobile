<p align="center">
  <img src="assets/brand/nexcord-logo.png" width="180" alt="Nexcord">
</p>

<h1 align="center">Nexcord Mobile</h1>

<p align="center">
  日本語ファーストの Discord クライアント Mod「<a href="https://github.com/yjpwk/Nexcord">Nexcord</a>」の iPhone 版
</p>

<p align="center">
  <a href="https://github.com/yua06nex-ofc/Nexcord-Mobile/releases/latest"><img src="https://img.shields.io/github/v/release/yua06nex-ofc/Nexcord-Mobile?label=%E6%9C%80%E6%96%B0%E7%89%88&color=ff8fb6" alt="最新版"></a>
  <a href="https://github.com/yua06nex-ofc/Nexcord-Mobile/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/yua06nex-ofc/Nexcord-Mobile/ci.yml?label=%E7%B5%84%E3%81%BF%E7%AB%8B%E3%81%A6" alt="組み立て"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/%E3%83%A9%E3%82%A4%E3%82%BB%E3%83%B3%E3%82%B9-GPL--3.0-6b7280" alt="GPL-3.0"></a>
</p>

Axiethic Ltd NEX が開発する Nexcord を、iPhone の Discord で使えるようにしたものです。Windows 版と同じ考え方（日本語で迷わない・軽い・見た目を自分好みに）で、iPhone ならではの機能も足しています。

> **まだ開発中です。** 毎日のように更新しています。崩れや不具合を見つけたら、[フォーラム](https://github.com/yua06nex-ofc/Nexcord-Mobile/discussions) で気軽に知らせてください。

## できること

### 見た目
- **テーマ**：色・グラデーション・背景の写真を選べます。写真とグラデーションは重ねて使えます。
- **Liquid Glass**：入力欄・タブバー・ボタンを、iOS のガラスのような見た目にします。
- **起動アニメーション**：開くときに Nexcord の起動アニメーションを流します。iOS の起動画面も Nexcord のものに替えます。
- **タブバー**：下の帯を「サーバー・DM・整理・Mirei・設定」のタブにします。

### 便利な機能
- **Mirei AI**：入力欄の下のバーから、会話の要約・返信の下書き・質問ができます（API キーは自分のものを使います）。
- **整理パネル**：サーバー・チャンネル・DM を、探しやすくまとめて開けます。
- **ログイン中の端末**：端末ごとに名前を付けたり、ほかの端末をログアウトしたりできます。
- **Nexcord のログイン画面**：認証アプリのコード・バックアップコード・SMS を選んでログインできます。
- **PC でログイン・PC と同期**：同じ Wi-Fi の Windows 版 Nexcord から、ログインや設定（Mirei AI の API キーなど）を暗号化して受け取れます。外のサーバーは通しません。
- そのほか、翻訳・通知のルール・宣伝の非表示・ファイル名の匿名化など、30 ほどのプラグインがあります。

### 安心して使うために
- **セーフモード**：起動直後に落ちることが 3 回続くと、次は Nexcord なしで起動します。
- **復旧メニュー**：iPhone を少し長めに振ると開き、セーフモードでの再起動や本体の取り直しができます。
- **電池にやさしく**：時間ごとの見張りを避け、画面が変わったときだけ動くように作っています。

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

## フォーラム

[GitHub Discussions](https://github.com/yua06nex-ofc/Nexcord-Mobile/discussions) を、日本語の掲示板として使っています。

| 分類 | 使い方 |
|---|---|
| 📣 Announcements | お知らせ（新しい版・大きな変更） |
| 🙏 Q&A | 不具合・困ったとき・使い方の質問 |
| 💡 Ideas | 要望・アイデア |
| 🙌 Show and tell | テーマ・カスタマイズの見せ合い |
| 💬 General | 雑談 |

トークン・パスワード・API キーは、どこにも書かないでください。

## 手伝ってくれる方へ

コードの書き方・テスト・リリースの決まりは [CONTRIBUTING.md](CONTRIBUTING.md) にまとめています。セキュリティの問題は、公開の Issue ではなく [SECURITY.md](SECURITY.md) の方法で知らせてください。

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

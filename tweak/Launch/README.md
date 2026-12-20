<!-- Nexcord Mobile, the iOS version of Nexcord / Copyright (c) 2026 Axiethic Ltd NEX / SPDX-License-Identifier: GPL-3.0-or-later -->

# 起動画面

アプリを開いてから、起動の動画が流れ始めるまでの間に、iOS が出す画面です。
Discord の起動画面（Discord のロゴ）の代わりに、起動の動画の最初のコマ（`../Resources/launch/NexcordLaunch.png`）を、画面いっぱいに出します。

- `NexcordLaunch.storyboard` は、CI（macOS）の `ibtool` が `NexcordLaunch.storyboardc` に組み立てて、`NexcordResources.bundle/launch/` に入れます。
- IPA を作るとき（`npm run ipa`）に、`launch/` の中身を `Discord.app` に移し、`Info.plist` の `UILaunchStoryboardName` を `NexcordLaunch` にします。
- `ibtool` が失敗したときは、起動画面は Discord のままになります（ほかの部品はそのまま作ります）。
- iOS は起動画面を覚えておくので、変わるのは IPA を入れ直したときです。

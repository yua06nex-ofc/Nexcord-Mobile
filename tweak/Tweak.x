/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

#import <Foundation/Foundation.h>

// まだ骨組みだけ。Discord に読み込まれたことをログに出すだけで、Discord の動作には何もしない。
//
// これから実装するもの（Nexcord リポジトリの docs/nexcord-ios.md「NexcordTweak の担当範囲」）:
//   - nexcord.js の注入。Discord が旧ブリッジ（RCTCxxBridge）か新アーキテクチャ（RCTHost）かを調べてから、フック先を決める
//   - JS の更新と、改ざんの確認
//   - SafeBoot
//   - 起動動画
//   - JS から呼ぶネイティブ機能（ファイル、フォント、暗号化）

%ctor {
    NSLog(@"[Nexcord] NexcordTweak loaded into %@", [[NSBundle mainBundle] bundleIdentifier]);
}

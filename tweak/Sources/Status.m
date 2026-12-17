/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 今回の起動で注入がどこまで進んだかを覚えておき、復旧メニューに表示する。
// 実機でしか確かめられないことを、ユーザーがスクリーンショット 1 枚で伝えられるようにするため。

#import "Nexcord.h"

static NSMutableDictionary<NSString *, NSString *> *Store(void) {
    static NSMutableDictionary *store;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ store = [NSMutableDictionary dictionary]; });
    return store;
}

void NXStatusSet(NSString *key, NSString *value) {
    NSMutableDictionary *store = Store();
    @synchronized (store) {
        if (value) store[key] = value;
        else [store removeObjectForKey:key];
    }
}

NSString *NXStatusGet(NSString *key) {
    NSMutableDictionary *store = Store();
    @synchronized (store) {
        return store[key];
    }
}

NSString *NXStatusSummary(void) {
    NSString *path = NXStatusGet(@"path");
    NSString *script = NXStatusGet(@"script");
    NSString *source = NXStatusGet(@"source");

    NSString *pathText = [path isEqualToString:@"bridgeless"] ? @"新方式（RCTInstance）"
                       : [path isEqualToString:@"bridge"] ? @"旧方式（RCTCxxBridge）"
                       : @"見つからない";

    NSString *scriptText;
    if ([script isEqualToString:@"done"]) scriptText = @"実行済み";
    else if ([script isEqualToString:@"queued"]) scriptText = @"実行待ち（終わらない場合はエラー）";
    else if ([script isEqualToString:@"safe"]) scriptText = @"セーフモードのため未実行";
    else if ([script isEqualToString:@"missing"]) scriptText = @"ファイルがないため未実行";
    else scriptText = @"未実行";

    NSString *sourceText = [source isEqualToString:@"cache"] ? @"ダウンロード版"
                         : [source isEqualToString:@"bundled"] ? @"同梱版"
                         : source ?: @"-";

    return [NSString stringWithFormat:@"JS の読み込み口：%@\nnexcord.js：%@（%@）", pathText, scriptText, sourceText];
}

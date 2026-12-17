/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// SafeBoot: 起動直後に落ちることが続いたら、次は Nexcord を読み込まずに素の Discord で起動する。
// 起動のたびに数を 1 増やし、起動して一定時間たったら 0 に戻す。

#import "Nexcord.h"

static const NSInteger kCrashLimit = 3;

static NSURL *StateURL(void) {
    return [NXDirectory() URLByAppendingPathComponent:@"boot.plist"];
}

static NSMutableDictionary *ReadState(void) {
    NSDictionary *state = [NSDictionary dictionaryWithContentsOfURL:StateURL()];
    return state ? [state mutableCopy] : [NSMutableDictionary dictionary];
}

static void WriteState(NSDictionary *state) {
    [state writeToURL:StateURL() atomically:YES];
}

NXSafeReason NXBeginBoot(void) {
    NSMutableDictionary *state = ReadState();
    NSInteger pending = [state[@"pending"] integerValue];
    BOOL manual = [state[@"safeNext"] boolValue];

    NXSafeReason reason = NXSafeReasonNone;
    if (manual) reason = NXSafeReasonManual;
    else if (pending >= kCrashLimit) reason = NXSafeReasonCrashes;

    // 手動のセーフモードは 1 回だけ
    state[@"safeNext"] = @NO;
    state[@"pending"] = @(reason == NXSafeReasonCrashes ? 0 : pending + 1);
    WriteState(state);

    if (reason != NXSafeReasonNone) NXLog(@"セーフモードで起動します（理由 %ld、連続失敗 %ld 回）", (long)reason, (long)pending);
    return reason;
}

void NXMarkBootHealthy(void) {
    NSMutableDictionary *state = ReadState();
    if ([state[@"pending"] integerValue] == 0) return;
    state[@"pending"] = @0;
    WriteState(state);
}

void NXSetSafeModeNextLaunch(BOOL enabled) {
    NSMutableDictionary *state = ReadState();
    state[@"safeNext"] = @(enabled);
    WriteState(state);
}

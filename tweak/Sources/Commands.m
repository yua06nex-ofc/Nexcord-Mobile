/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の JS から tweak に頼みごとをする仕組み。
// 公開版の Discord では JS から Discord を再読み込みできないため、JS は React Native の SettingsManager で
// NSUserDefaults の "nexcord.command" に {"id": …, "action": "reload", "payload": {…}} を書き、tweak がそれを見て実行する。
// 結果を返す操作（写真を選ぶなど）は、NexcordBridge.onNativeResult(id, result) で JS に返す（NXReply）。
// v0.0.34 の実機で、写真を選んでも結果が JS に届かず「写真を選んでいます…」のままになった。呼び出しが届いたかは
// tweak からは分からないので、結果は NSUserDefaults の "nexcord.results" にも残し、JS は待っている間それも読みに来る
// （予備の道）。どこまで進んだかを "nexcord.trace" に残し、JS の診断に出す。

#import <UIKit/UIKit.h>
#import "Nexcord.h"

static NSString *const kCommandKey = @"nexcord.command";
static NSString *const kResultsKey = @"nexcord.results";
static NSString *const kTraceKey = @"nexcord.trace";
static const NSUInteger kMaxResults = 6;
static const NSTimeInterval kResultLifetime = 15 * 60;
// 予備の道に残す結果の大きさの上限（NSUserDefaults に大きなものを置かないように）
static const NSUInteger kMaxStoredResultBytes = 900 * 1024;
static const NSUInteger kMaxTrace = 24;
static NSString *gLastCommandId;

static NSString *JSONText(id object) {
    if (!object || ![NSJSONSerialization isValidJSONObject:object]) return nil;
    NSData *data = [NSJSONSerialization dataWithJSONObject:object options:0 error:nil];
    return data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : nil;
}

static id ParseJSON(NSString *text) {
    if (![text isKindOfClass:[NSString class]] || !text.length) return nil;
    return [NSJSONSerialization JSONObjectWithData:[text dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
}

static long long NowMs(void) {
    return (long long)([[NSDate date] timeIntervalSince1970] * 1000);
}

void NXTrace(NSString *format, ...) {
    va_list args;
    va_start(args, format);
    NSString *message = [[NSString alloc] initWithFormat:format arguments:args];
    va_end(args);
    NXLog(@"%@", message);
    dispatch_async(dispatch_get_main_queue(), ^{
        NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
        id old = ParseJSON([defaults stringForKey:kTraceKey]);
        NSMutableArray *list = [old isKindOfClass:[NSArray class]] ? [old mutableCopy] : [NSMutableArray array];
        [list addObject:@{@"at": @(NowMs()), @"text": message}];
        while (list.count > kMaxTrace) [list removeObjectAtIndex:0];
        NSString *text = JSONText(list);
        if (text) [defaults setObject:text forKey:kTraceKey];
    });
}

/** 結果を NSUserDefaults に残す（新しいものを後ろに。古いもの・多すぎるものは消す） */
static void StoreResult(NSString *requestId, NSDictionary *result) {
    NSDictionary *entry = @{@"id": requestId, @"at": @(NowMs()), @"result": result};
    if (JSONText(entry).length > kMaxStoredResultBytes) {
        entry = @{@"id": requestId, @"at": @(NowMs()), @"result": @{@"ok": @NO, @"error": @"結果が大きすぎて、予備の道では返せませんでした"}};
    }
    NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
    id old = ParseJSON([defaults stringForKey:kResultsKey]);
    NSMutableArray *list = [NSMutableArray array];
    long long limit = NowMs() - (long long)(kResultLifetime * 1000);
    if ([old isKindOfClass:[NSArray class]]) {
        for (NSDictionary *item in old) {
            if (![item isKindOfClass:[NSDictionary class]]) continue;
            if ([item[@"id"] isEqual:requestId]) continue;
            if ([item[@"at"] longLongValue] < limit) continue;
            [list addObject:item];
        }
    }
    [list addObject:entry];
    while (list.count > kMaxResults) [list removeObjectAtIndex:0];
    NSString *text = JSONText(list);
    if (text) [defaults setObject:text forKey:kResultsKey];
}

void NXReply(NSString *requestId, NSDictionary *result) {
    if (!requestId.length) return;
    NSDictionary *value = [NSJSONSerialization isValidJSONObject:(result ?: @{})] ? (result ?: @{}) : @{@"ok": @NO, @"error": @"結果を JSON にできませんでした"};
    dispatch_async(dispatch_get_main_queue(), ^{
        // 先に残してから呼ぶ（JS がすぐ読みに来ても見つかるように）
        StoreResult(requestId, value);
        BOOL called = NXCallJS(@"onNativeResult", @[requestId, value]);
        NSString *summary = [value[@"ok"] boolValue] ? @"成功" : [value[@"cancelled"] boolValue] ? @"取り消し" : [NSString stringWithFormat:@"失敗（%@）", value[@"error"] ?: @"-"];
        if (called) NXTrace(@"結果を返しました：%@", summary);
        else NXTrace(@"結果を直接は返せませんでした（予備の道に残しました）：%@・JS %@・読み込み口 %@", summary, NXStatusGet(@"script") ?: @"-", NXStatusGet(@"path") ?: @"-");
    });
}

static void HandleCommand(void) {
    NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
    NSString *raw = [defaults stringForKey:kCommandKey];
    if (!raw.length) return;
    NSDictionary *command = [NSJSONSerialization JSONObjectWithData:[raw dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    // 先に消す（消したことでもう一度知らせが来るが、そのときは空なので何もしない）
    [defaults removeObjectForKey:kCommandKey];
    if (![command isKindOfClass:[NSDictionary class]]) return;

    NSString *commandId = [command[@"id"] description];
    if (commandId && [commandId isEqualToString:gLastCommandId]) return;
    gLastCommandId = commandId;

    NSString *action = command[@"action"];
    if ([action isKindOfClass:[NSString class]] && ![action isEqualToString:@"powerState"] && ![action isEqualToString:@"memoryUsage"]) NXTrace(@"頼まれました：%@", action);
    else NXLog(@"JS から頼まれました: %@", action);
    if ([action isEqualToString:@"reload"]) {
        NXReloadApp();
    } else if ([action isEqualToString:@"menu"]) {
        NXShowRecoveryMenu();
    } else if (![action isKindOfClass:[NSString class]] || (!NXHandleMediaCommand(action, command) && !NXHandleMemoryCommand(action, command) && !NXHandleDeviceCommand(action, command))) {
        NXLog(@"知らない頼みごとです: %@", action);
    }
}

void NXCommandsBegin(void) {
    // 前回の起動で残った頼みごと・結果・記録は使わない
    NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
    [defaults removeObjectForKey:kCommandKey];
    [defaults removeObjectForKey:kResultsKey];
    [defaults removeObjectForKey:kTraceKey];
    [[NSNotificationCenter defaultCenter] addObserverForName:NSUserDefaultsDidChangeNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *note) {
        HandleCommand();
    }];
}

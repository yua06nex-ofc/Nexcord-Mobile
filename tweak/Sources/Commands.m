/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の JS から tweak に頼みごとをする仕組み。
// 公開版の Discord では JS から Discord を再読み込みできないため、JS は React Native の SettingsManager で
// NSUserDefaults の "nexcord.command" に {"id": …, "action": "reload", "payload": {…}} を書き、tweak がそれを見て実行する。
// 結果を返す操作（写真を選ぶなど）は、NexcordBridge.onNativeResult(id, result) で JS に返す（Media.m）。

#import <UIKit/UIKit.h>
#import "Nexcord.h"

static NSString *const kCommandKey = @"nexcord.command";
static NSString *gLastCommandId;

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
    NXLog(@"JS から頼まれました: %@", action);
    if ([action isEqualToString:@"reload"]) {
        NXReloadApp();
    } else if ([action isEqualToString:@"menu"]) {
        NXShowRecoveryMenu();
    } else if (![action isKindOfClass:[NSString class]] || (!NXHandleMediaCommand(action, command) && !NXHandleMemoryCommand(action, command) && !NXHandleDeviceCommand(action, command))) {
        NXLog(@"知らない頼みごとです: %@", action);
    }
}

void NXCommandsBegin(void) {
    // 前回の起動で残った頼みごとは実行しない
    [[NSUserDefaults standardUserDefaults] removeObjectForKey:kCommandKey];
    [[NSNotificationCenter defaultCenter] addObserverForName:NSUserDefaultsDidChangeNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *note) {
        HandleCommand();
    }];
}

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 軽量モード（JS の NexcordLite）から頼まれて、使っていないメモリを iOS に返す（Commands.m から呼ぶ）。
// Windows 版がバックグラウンドの Discord のワーキングセットを空にするのに合わせたもの。
// やること：
//   1. メモリが足りないときの知らせ（UIApplicationDidReceiveMemoryWarningNotification）を流す。
//      React Native の画像のキャッシュ・画像の部品のキャッシュが空になり、Hermes もごみを集める。
//   2. NSURLCache のメモリの分だけを空にする（ディスクの分は残すので、通信は増えない）。
//   3. malloc が持っている空きのページを iOS に返す。
// 見た目・アニメーション・設定には手を入れない。バックグラウンドのときは、少し待ってもまだ戻っていなければ行う
// （すぐ戻ってきたときに画像を読み直させないため）。

#import <UIKit/UIKit.h>
#import <mach/mach.h>
#import <malloc/malloc.h>
#import "Nexcord.h"

static NSString *const kLastKey = @"nexcord.lite.last";
static const NSTimeInterval kMinGap = 30;
static const NSTimeInterval kBackgroundDelay = 5;
static const NSTimeInterval kSettleDelay = 1.5;

static BOOL gBusy;
static NSUInteger gGeneration;
static NSDate *gLastTrim;

static void Reply(NSString *requestId, NSDictionary *result) {
    if (!requestId.length) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!NXCallJS(@"onNativeResult", @[requestId, result ?: @{}])) NXLog(@"結果を JS に返せませんでした: %@", requestId);
    });
}

uint64_t NXMemoryFootprint(void) {
    task_vm_info_data_t info;
    mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
    if (task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&info, &count) != KERN_SUCCESS) return 0;
    return info.phys_footprint;
}

static void ReleaseCaches(void) {
    [[NSNotificationCenter defaultCenter] postNotificationName:UIApplicationDidReceiveMemoryWarningNotification object:[UIApplication sharedApplication]];
    NSURLCache *cache = [NSURLCache sharedURLCache];
    NSUInteger capacity = cache.memoryCapacity;
    cache.memoryCapacity = 0;
    cache.memoryCapacity = capacity;
    malloc_zone_pressure_relief(NULL, 0);
}

static NSDictionary *LastTrim(void) {
    NSDictionary *last = [[NSUserDefaults standardUserDefaults] dictionaryForKey:kLastKey];
    return [last isKindOfClass:[NSDictionary class]] ? last : nil;
}

static void Trim(NSString *requestId, BOOL background) {
    UIApplication *app = [UIApplication sharedApplication];
    if (gBusy || (gLastTrim && -[gLastTrim timeIntervalSinceNow] < kMinGap)) {
        Reply(requestId, @{@"ok": @NO, @"error": @"wait"});
        return;
    }
    if (background && app.applicationState != UIApplicationStateBackground) {
        Reply(requestId, @{@"ok": @NO, @"error": @"foreground"});
        return;
    }
    gBusy = YES;
    NSUInteger generation = ++gGeneration;

    // 待っている間に止められないように、バックグラウンドの時間をもらう
    __block UIBackgroundTaskIdentifier task = UIBackgroundTaskInvalid;
    void (^finish)(void) = ^{
        if (generation == gGeneration) gBusy = NO;
        if (task != UIBackgroundTaskInvalid) {
            [app endBackgroundTask:task];
            task = UIBackgroundTaskInvalid;
        }
    };
    task = [app beginBackgroundTaskWithName:@"NexcordLite" expirationHandler:^{ finish(); }];

    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)((background ? kBackgroundDelay : 0) * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (!gBusy || generation != gGeneration) return;
        if (background && app.applicationState != UIApplicationStateBackground) {
            finish();
            Reply(requestId, @{@"ok": @NO, @"error": @"foreground"});
            return;
        }
        uint64_t before = NXMemoryFootprint();
        ReleaseCaches();
        // Hermes のごみ集めと画像の後片付けが終わるのを少し待ってから、もう一度返して量を測る
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kSettleDelay * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            if (!gBusy || generation != gGeneration) return;
            malloc_zone_pressure_relief(NULL, 0);
            uint64_t after = NXMemoryFootprint();
            uint64_t freed = before > after ? before - after : 0;
            gLastTrim = [NSDate date];
            NSDictionary *result = @{
                @"before": @(before),
                @"after": @(after),
                @"freed": @(freed),
                @"at": @((long long)([gLastTrim timeIntervalSince1970] * 1000)),
                @"background": @(background),
            };
            [[NSUserDefaults standardUserDefaults] setObject:result forKey:kLastKey];
            NXStatusSet(@"軽量モード", [NSString stringWithFormat:@"%.0f MB を返しました", freed / 1048576.0]);
            NXLog(@"軽量モード: %llu MB → %llu MB", before / 1048576, after / 1048576);
            finish();
            NSMutableDictionary *reply = [result mutableCopy];
            reply[@"ok"] = @YES;
            Reply(requestId, reply);
        });
    });
}

BOOL NXHandleMemoryCommand(NSString *action, NSDictionary *command) {
    NSString *requestId = [command[@"id"] description];
    NSDictionary *payload = [command[@"payload"] isKindOfClass:[NSDictionary class]] ? command[@"payload"] : @{};
    if ([action isEqualToString:@"trimMemory"]) {
        Trim(requestId, [payload[@"background"] boolValue]);
        return YES;
    }
    if ([action isEqualToString:@"memoryUsage"]) {
        NSMutableDictionary *reply = [@{@"ok": @YES, @"footprint": @(NXMemoryFootprint())} mutableCopy];
        NSDictionary *last = LastTrim();
        if (last) reply[@"last"] = last;
        Reply(requestId, reply);
        return YES;
    }
    return NO;
}

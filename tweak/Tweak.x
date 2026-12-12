/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord が自分の JS（main.jsbundle）を実行する直前に、次の順で JS を実行させる。
//   1. 前置き（__NEXCORD_NATIVE__：版、セーフモードかどうか など）
//   2. nexcord.js（セーフモードなら飛ばす）
//   3. Discord 本体
//
// Logos は internal 生成器を使う（Makefile）。CydiaSubstrate に頼らず ObjC ランタイムで差し替えるので、
// 脱獄なしで IPA に組み込んでもそのまま動く。

#import <UIKit/UIKit.h>
#import "Sources/Nexcord.h"

@interface RCTCxxBridge : NSObject
- (void)executeApplicationScript:(NSData *)script url:(NSURL *)url async:(BOOL)async;
@end

__weak id NXCurrentBridge;

static const NSTimeInterval kHealthyAfter = 20.0;
static NSDate *gShakeStarted;

%group Bridge
%hook RCTCxxBridge

- (void)executeApplicationScript:(NSData *)script url:(NSURL *)url async:(BOOL)async {
    if (![url.absoluteString containsString:@"main.jsbundle"]) {
        %orig;
        return;
    }

    NXCurrentBridge = self;
    NXSafeReason safe = NXBeginBoot();

    NSString *source = @"skipped";
    NSData *bundle = nil;
    if (safe == NXSafeReasonNone) bundle = NXLoadBundle(&source);

    %orig(NXPreamble(safe, source), [NSURL URLWithString:@"nexcord://preamble.js"], async);
    if (bundle) {
        %orig(bundle, [NSURL URLWithString:@"nexcord://nexcord.js"], async);
    } else if (safe == NXSafeReasonNone) {
        NXLog(@"nexcord.js が見つからないため、素の Discord で起動します");
    }

    %orig;

    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kHealthyAfter * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (UIApplication.sharedApplication.applicationState == UIApplicationStateActive) NXMarkBootHealthy();
    });
}

%end
%end

%hook UIWindow

- (void)motionBegan:(UIEventSubtype)motion withEvent:(UIEvent *)event {
    if (motion == UIEventSubtypeMotionShake) gShakeStarted = [NSDate date];
    %orig;
}

- (void)motionEnded:(UIEventSubtype)motion withEvent:(UIEvent *)event {
    if (motion == UIEventSubtypeMotionShake && gShakeStarted) {
        // 少し長めに振ったときだけ開く（Discord 本体の「振って報告」と区別する）
        NSTimeInterval length = -[gShakeStarted timeIntervalSinceNow];
        gShakeStarted = nil;
        if (length >= 0.5) {
            NXShowRecoveryMenu();
            return;
        }
    }
    %orig;
}

%end

%ctor {
    NXLog(@"NexcordTweak %s を読み込みました（%@）", NX_VERSION, [NSBundle mainBundle].bundleIdentifier);
    if (NSClassFromString(@"RCTCxxBridge")) %init(Bridge);
    else NXLog(@"RCTCxxBridge が見つかりません。Discord の仕組みが変わった可能性があります");
    %init;
}

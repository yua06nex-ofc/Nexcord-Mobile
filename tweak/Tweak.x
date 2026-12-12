/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の JS（main.jsbundle）に、Nexcord の JS を差し込む。
// Discord の React Native には JS の読み込み口が 2 種類あり、両方に対応する。
//
//   新方式（RCTInstance、bridgeless）：Discord 357 以降はこちら（Info.plist の RCTNewArchEnabled）
//     Discord 本体 → 前置き＋nexcord.js の順に実行する。
//     本体より先に実行すると、本体が読み込まれる前に溜まっていた処理（アプリ画面の起動など）が
//     先に流れてしまい、起動に失敗するため。本体の実行後でも、React の最初の描画より前には間に合う。
//   旧方式（RCTCxxBridge）：前置き → nexcord.js → Discord 本体 の順に実行する。
//
// Logos は internal 生成器を使う（Makefile）。CydiaSubstrate に頼らず ObjC ランタイムで差し替えるので、
// 脱獄なしで IPA に組み込んでもそのまま動く。

#import <UIKit/UIKit.h>
#import <objc/runtime.h>
#import "Sources/Nexcord.h"

@interface RCTCxxBridge : NSObject
- (void)executeApplicationScript:(NSData *)script url:(NSURL *)url async:(BOOL)async;
@end

@interface RCTInstance : NSObject
- (void)_loadScriptFromSource:(id)source;
@end

/** RCTInstance に渡す JS。RCTSource と同じ形（url / data / length / filesChangedCount）にする */
@interface NXScriptSource : NSObject
@property (nonatomic, strong) NSURL *url;
@property (nonatomic, strong) NSData *data;
@property (nonatomic) NSUInteger length;
@property (nonatomic) NSInteger filesChangedCount;
@end

@implementation NXScriptSource
@end

__weak id NXCurrentBridge;

static const NSTimeInterval kHealthyAfter = 20.0;
static NSDate *gShakeStarted;
static char kInjectedKey;
// RCTInstance が読み込みを頼まれた数と、読み終えた数。読み込みは頼んだ順に進む
static NSInteger gBundlesScheduled;
static NSInteger gBundlesLoaded;
static NSInteger gScriptBundleIndex;

static void ScheduleHealthyMark(void) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kHealthyAfter * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (UIApplication.sharedApplication.applicationState == UIApplicationStateActive) NXMarkBootHealthy();
    });
}

/** 前置き＋nexcord.js を 1 本の JS にまとめる。出さない場合は nil */
static NSData *BuildScript(NSString *path) {
    NXSafeReason safe = NXBeginBoot();
    NSString *source = @"skipped";
    NSData *bundle = nil;
    if (safe == NXSafeReasonNone) bundle = NXLoadBundle(&source);
    NXStatusSet(@"source", source);

    if (safe != NXSafeReasonNone) {
        NXStatusSet(@"script", @"safe");
        return nil;
    }
    if (!bundle) {
        NXStatusSet(@"script", @"missing");
        NXLog(@"nexcord.js が見つからないため、素の Discord で起動します");
        return nil;
    }

    NSMutableData *script = [NXPreamble(safe, source, path, NXConsumeDiagnosticsRequest(bundle)) mutableCopy];
    [script appendData:bundle];
    NXStatusSet(@"script", @"queued");
    return script;
}

%group Bridgeless
%hook RCTInstance

- (void)_loadScriptFromSource:(id)source {
    @synchronized ([NXScriptSource class]) { gBundlesScheduled++; }
    %orig;

    // 1 つの RCTInstance につき 1 回だけ（Discord が後から別の JS を読み込んでも重ねない）
    if (objc_getAssociatedObject(self, &kInjectedKey)) return;
    objc_setAssociatedObject(self, &kInjectedKey, @YES, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    NXStatusSet(@"path", @"bridgeless");

    NSData *script = BuildScript(@"bridgeless");
    if (script) {
        NXScriptSource *ours = [NXScriptSource new];
        ours.url = [NSURL URLWithString:@"nexcord://nexcord.js"];
        ours.data = script;
        ours.length = script.length;
        @synchronized ([NXScriptSource class]) { gScriptBundleIndex = ++gBundlesScheduled; }
        %orig(ours);
    }
    ScheduleHealthyMark();
}

%end
%end

%group Bridge
%hook RCTCxxBridge

- (void)executeApplicationScript:(NSData *)script url:(NSURL *)url async:(BOOL)async {
    if (![url.absoluteString containsString:@"main.jsbundle"]) {
        %orig;
        return;
    }

    NXCurrentBridge = self;
    NXStatusSet(@"path", @"bridge");
    NSData *ours = BuildScript(@"bridge");
    if (ours) {
        %orig(ours, [NSURL URLWithString:@"nexcord://nexcord.js"], async);
        // 旧方式は読み込み完了の知らせがないので、例外なく戻ったら実行済みとみなす
        NXStatusSet(@"script", @"done");
    }

    %orig;
    ScheduleHealthyMark();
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

    BOOL hooked = NO;
    if (NSClassFromString(@"RCTInstance") && class_getInstanceMethod(NSClassFromString(@"RCTInstance"), @selector(_loadScriptFromSource:))) {
        %init(Bridgeless);
        hooked = YES;
    }
    if (NSClassFromString(@"RCTCxxBridge")) {
        %init(Bridge);
        hooked = YES;
    }
    if (!hooked) NXLog(@"JS の読み込み口が見つかりません。Discord の仕組みが変わった可能性があります");

    // RCTInstance は JS を読み終えるたびにこの知らせを出す。2 本目（nexcord.js）が来たら実行済み
    [[NSNotificationCenter defaultCenter] addObserverForName:@"RCTInstanceDidLoadBundle" object:nil queue:nil usingBlock:^(NSNotification *note) {
        NSInteger loaded, expected;
        @synchronized ([NXScriptSource class]) {
            loaded = ++gBundlesLoaded;
            expected = gScriptBundleIndex;
        }
        if (expected && loaded >= expected && [NXStatusGet(@"script") isEqualToString:@"queued"]) NXStatusSet(@"script", @"done");
    }];

    %init;
}

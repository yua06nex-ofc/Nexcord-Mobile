/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の JS（main.jsbundle）に、Nexcord の JS を差し込む。
// Discord の React Native には JS の読み込み口が 2 種類あり、両方に対応する。
//
//   新方式（RCTInstance、bridgeless）：Discord 357 以降はこちら（Info.plist の RCTNewArchEnabled）
//     前置き＋nexcord.js → Discord 本体 → 後置き（after-main.js）の順に実行する。
//     本体より先に動くことで、Metro のモジュール定義（__d）を横取りして一覧を作れる。
//   旧方式（RCTCxxBridge）：前置き＋nexcord.js → Discord 本体 の順に実行する。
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
- (void)callFunctionOnJSModule:(NSString *)moduleName method:(NSString *)method args:(NSArray *)args;
@end

static __weak RCTInstance *gCurrentInstance;

BOOL NXCallJS(NSString *method, NSArray *args) {
    RCTInstance *instance = gCurrentInstance;
    if (!instance || ![instance respondsToSelector:@selector(callFunctionOnJSModule:method:args:)]) return NO;
    // nexcord.js が登録していない場合、React Native はエラーにする。実行済みのときだけ呼ぶ
    if (![NXStatusGet(@"script") isEqualToString:@"done"]) return NO;
    [instance callFunctionOnJSModule:@"NexcordBridge" method:method args:args ?: @[]];
    return YES;
}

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
static NSInteger gMainBundleIndex;

static void ScheduleHealthyMark(void) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kHealthyAfter * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (UIApplication.sharedApplication.applicationState == UIApplicationStateActive) NXMarkBootHealthy();
    });
}

static NXScriptSource *MakeSource(NSString *name, NSData *data) {
    NXScriptSource *source = [NXScriptSource new];
    source.url = [NSURL URLWithString:[@"nexcord://" stringByAppendingString:name]];
    source.data = data;
    source.length = data.length;
    return source;
}

/** Discord 本体の後に実行する短い JS。nexcord.js が登録した後処理を呼ぶ */
static NSData *AfterMainScript(void) {
    return [@"try{var f=globalThis.__NEXCORD_AFTER_MAIN__;if(typeof f===\"function\")f()}catch(e){}" dataUsingEncoding:NSUTF8StringEncoding];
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
    // 1 つの RCTInstance につき 1 回だけ（Discord が後から別の JS を読み込んでも重ねない）
    if (objc_getAssociatedObject(self, &kInjectedKey)) {
        @synchronized ([NXScriptSource class]) { gBundlesScheduled++; }
        %orig;
        return;
    }
    objc_setAssociatedObject(self, &kInjectedKey, @YES, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    gCurrentInstance = self;
    NXStatusSet(@"path", @"bridgeless");

    // 読み込みは頼んだ順に、JS スレッドで 1 本ずつ進む。
    // nexcord.js の読み込みが終わると、本体待ちで溜まっていた処理（画面の起動やイベント）も流れ出すが、
    // それらは JS スレッドの待ち行列の後ろに並ぶので、Discord 本体と後置きより後に動く（RN 0.86 の
    // ReactInstance::loadScript と BufferedRuntimeExecutor::flush で確認）。
    NSData *script = BuildScript(@"bridgeless");
    if (script) {
        @synchronized ([NXScriptSource class]) { gBundlesScheduled++; }
        %orig(MakeSource(@"nexcord.js", script));
    }

    @synchronized ([NXScriptSource class]) { gMainBundleIndex = ++gBundlesScheduled; }
    %orig;

    if (script) {
        // Discord 本体の後に、nexcord.js が登録した後処理（設定画面などの準備）を呼ぶ。
        // 読み終えた知らせは、例外なく実行できた JS についてだけ届く。nexcord.js が失敗すると数が 1 つ足りず、
        // この後置きの番号まで届かないので、「実行済み」と区別できる
        @synchronized ([NXScriptSource class]) { gScriptBundleIndex = ++gBundlesScheduled; }
        %orig(MakeSource(@"after-main.js", AfterMainScript()));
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
    if (ours) %orig(AfterMainScript(), [NSURL URLWithString:@"nexcord://after-main.js"], async);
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
    // 振ったら開く。以前は 0.5 秒以上振ったときだけにしていたが、開きにくかったので条件を外した
    if (motion == UIEventSubtypeMotionShake && gShakeStarted) {
        gShakeStarted = nil;
        NXShowRecoveryMenu();
        return;
    }
    %orig;
}

- (void)becomeKeyWindow {
    %orig;
    NXAttachMenuGesture(self);
}

%end

%ctor {
    NXLog(@"NexcordTweak %s を読み込みました（%@）", NX_VERSION, [NSBundle mainBundle].bundleIdentifier);
    NXCommandsBegin();
    NXDeviceBegin();
    NXMediaBegin();
    NXGlassBegin();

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

    // RCTInstance は JS を例外なく読み終えるたびにこの知らせを出す。後置きの番号まで届いたら、nexcord.js も実行済み
    [[NSNotificationCenter defaultCenter] addObserverForName:@"RCTInstanceDidLoadBundle" object:nil queue:nil usingBlock:^(NSNotification *note) {
        NSInteger loaded, expected;
        @synchronized ([NXScriptSource class]) {
            loaded = ++gBundlesLoaded;
            expected = gScriptBundleIndex;
        }
        if (expected && loaded >= expected && [NXStatusGet(@"script") isEqualToString:@"queued"]) NXStatusSet(@"script", @"done");
        if (gMainBundleIndex && loaded == gMainBundleIndex) NXStartupSetStage(@"bundleLoaded");
    }];
    // 旧方式（RCTCxxBridge）では JS を読み終えるとこちらが来る
    [[NSNotificationCenter defaultCenter] addObserverForName:@"RCTJavaScriptDidLoadNotification" object:nil queue:nil usingBlock:^(NSNotification *note) {
        NXStartupSetStage(@"bundleLoaded");
    }];

    NXStartupBegin();

    %init;
}

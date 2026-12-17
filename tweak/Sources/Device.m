/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// iOS だけの機能（Commands.m から呼ぶ）。
//   ・ホーム画面のアイコンを長押ししたときのメニュー（クイックアクション）。項目は JS が決める（setShortcuts）。
//     押されたら「押された項目」を覚えて JS に知らせ、JS が takeShortcut で受け取る（起動前に押されても失われない）。
//   ・電池の残り・充電中か・低電力モード（powerState）。低電力モードが切り替わったら JS に知らせる。
//   ・画面の書き換えの上限（setFrameCap）。CADisplayLink で動くもの（React Native の動き、動く絵文字・GIF など）を
//     1 秒 60 回までにする。ProMotion（120Hz）の iPhone で電池を節約する。動きは止めない（ふつうの iPhone と同じ回数になる）。
// Discord は UIScene を使うので、メニューは SceneDelegate の windowScene:performActionForShortcutItem:… と
// scene:willConnectToSession:options:（メニューから起動したとき）で受け取る。

#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
#import <objc/runtime.h>
#import "Nexcord.h"

static NSString *const kPendingKey = @"nexcord.shortcut.pending";
static NSString *const kTypePrefix = @"nexcord.";
static const NSUInteger kMaxShortcuts = 4;

static void Reply(NSString *requestId, NSDictionary *result) {
    if (!requestId.length) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!NXCallJS(@"onNativeResult", @[requestId, result ?: @{}])) NXLog(@"結果を JS に返せませんでした: %@", requestId);
    });
}

/** JS が onNativeEvent を持っているか。古い nexcord.js に知らせると、知らない関数としてエラーになるので、
 *  この版の頼みごと（setShortcuts など）が一度でも来てから知らせる */
static BOOL gEventsReady;

BOOL NXEventsReady(void) {
    return gEventsReady;
}

static void Emit(NSString *name, NSDictionary *payload) {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (gEventsReady) NXCallJS(@"onNativeEvent", @[name, payload ?: @{}]);
    });
}

// ---- クイックアクション ----

/** Nexcord の項目なら覚えて JS に知らせる。Nexcord の項目でなければ NO */
static BOOL Deliver(UIApplicationShortcutItem *item) {
    if (![item.type hasPrefix:kTypePrefix]) return NO;
    NSMutableDictionary *payload = [@{@"type": [item.type substringFromIndex:kTypePrefix.length]} mutableCopy];
    if ([item.userInfo isKindOfClass:[NSDictionary class]]) payload[@"userInfo"] = item.userInfo;
    payload[@"at"] = @((long long)([[NSDate date] timeIntervalSince1970] * 1000));
    [[NSUserDefaults standardUserDefaults] setObject:payload forKey:kPendingKey];
    NXLog(@"ホーム画面のメニューが押されました: %@", payload[@"type"]);
    Emit(@"shortcut", payload);
    return YES;
}

static void SetShortcuts(NSArray *items) {
    NSMutableArray<UIApplicationShortcutItem *> *list = [NSMutableArray array];
    for (NSDictionary *entry in items) {
        if (![entry isKindOfClass:[NSDictionary class]]) continue;
        NSString *type = entry[@"type"];
        NSString *title = entry[@"title"];
        if (![type isKindOfClass:[NSString class]] || ![title isKindOfClass:[NSString class]] || !type.length || !title.length) continue;
        NSString *subtitle = [entry[@"subtitle"] isKindOfClass:[NSString class]] ? entry[@"subtitle"] : nil;
        UIApplicationShortcutIcon *icon = [entry[@"icon"] isKindOfClass:[NSString class]] ? [UIApplicationShortcutIcon iconWithSystemImageName:entry[@"icon"]] : nil;
        NSMutableDictionary<NSString *, id<NSSecureCoding>> *info = [NSMutableDictionary dictionary];
        if ([entry[@"userInfo"] isKindOfClass:[NSDictionary class]]) {
            [(NSDictionary *)entry[@"userInfo"] enumerateKeysAndObjectsUsingBlock:^(id key, id value, BOOL *stop) {
                if ([key isKindOfClass:[NSString class]] && [value isKindOfClass:[NSString class]]) info[key] = value;
            }];
        }
        [list addObject:[[UIApplicationShortcutItem alloc] initWithType:[kTypePrefix stringByAppendingString:type] localizedTitle:title localizedSubtitle:subtitle icon:icon userInfo:info]];
        if (list.count >= kMaxShortcuts) break;
    }
    // Discord 自身の項目（Nexcord のものでない項目）は残す
    NSMutableArray<UIApplicationShortcutItem *> *merged = [NSMutableArray array];
    for (UIApplicationShortcutItem *existing in [UIApplication sharedApplication].shortcutItems ?: @[]) {
        if (![existing.type hasPrefix:kTypePrefix]) [merged addObject:existing];
    }
    [merged addObjectsFromArray:list];
    [UIApplication sharedApplication].shortcutItems = merged;
}

static void HookSceneDelegate(void) {
    Class cls = NSClassFromString(@"SceneDelegate");
    if (!cls) {
        NXLog(@"SceneDelegate が見つからないため、ホーム画面のメニューは使えません");
        NXStatusSet(@"shortcuts", @"no-scene-delegate");
        return;
    }

    SEL perform = @selector(windowScene:performActionForShortcutItem:completionHandler:);
    Method performMethod = class_getInstanceMethod(cls, perform);
    if (performMethod) {
        typedef void (*PerformIMP)(id, SEL, UIWindowScene *, UIApplicationShortcutItem *, void (^)(BOOL));
        PerformIMP original = (PerformIMP)method_getImplementation(performMethod);
        method_setImplementation(performMethod, imp_implementationWithBlock(^(id delegate, UIWindowScene *scene, UIApplicationShortcutItem *item, void (^done)(BOOL)) {
            if (Deliver(item)) {
                if (done) done(YES);
                return;
            }
            original(delegate, perform, scene, item, done);
        }));
    } else {
        class_addMethod(cls, perform, imp_implementationWithBlock(^(id delegate, UIWindowScene *scene, UIApplicationShortcutItem *item, void (^done)(BOOL)) {
            BOOL handled = Deliver(item);
            if (done) done(handled);
        }), "v@:@@@?");
    }

    SEL connect = @selector(scene:willConnectToSession:options:);
    Method connectMethod = class_getInstanceMethod(cls, connect);
    if (connectMethod) {
        typedef void (*ConnectIMP)(id, SEL, UIScene *, UISceneSession *, UISceneConnectionOptions *);
        ConnectIMP original = (ConnectIMP)method_getImplementation(connectMethod);
        method_setImplementation(connectMethod, imp_implementationWithBlock(^(id delegate, UIScene *scene, UISceneSession *session, UISceneConnectionOptions *options) {
            original(delegate, connect, scene, session, options);
            if (options.shortcutItem) Deliver(options.shortcutItem);
        }));
    }
    NXStatusSet(@"shortcuts", @"ready");
}

// ---- 画面の書き換えの上限 ----

static NSString *const kFrameCapKey = @"nexcord.power.frameCap";
/** 0 は上限なし */
static NSInteger gFrameCap;
static NSHashTable<CADisplayLink *> *gLinks;
static char kRequestedKey;

typedef void (*SetRangeIMP)(id, SEL, CAFrameRateRange);
typedef void (*SetFPSIMP)(id, SEL, NSInteger);
typedef void (*AddToRunLoopIMP)(id, SEL, NSRunLoop *, NSRunLoopMode);
static SetRangeIMP gSetRange;
static SetFPSIMP gSetFPS;
static AddToRunLoopIMP gAddToRunLoop;

/** 頼まれた範囲を、上限に収める（最小 ≤ 望み ≤ 最大 を保つ） */
static CAFrameRateRange ClampRange(CAFrameRateRange r, float cap) API_AVAILABLE(ios(15.0)) {
    float maximum = (r.maximum <= 0 || r.maximum > cap) ? cap : r.maximum;
    float preferred = (r.preferred <= 0 || r.preferred > maximum) ? maximum : r.preferred;
    float minimum = r.minimum > 0 ? MIN(r.minimum, preferred) : MIN(30.0f, preferred);
    return CAFrameRateRangeMake(minimum, maximum, preferred);
}

static void Remember(CADisplayLink *link, CAFrameRateRange range) {
    objc_setAssociatedObject(link, &kRequestedKey, [NSValue valueWithBytes:&range objCType:@encode(CAFrameRateRange)], OBJC_ASSOCIATION_RETAIN_NONATOMIC);
}

/** 頼まれた範囲（覚えていなければ今の範囲）に、上限をかけて設定する */
static void ApplyCap(CADisplayLink *link) API_AVAILABLE(ios(15.0)) {
    NSValue *saved = objc_getAssociatedObject(link, &kRequestedKey);
    CAFrameRateRange requested = CAFrameRateRangeDefault;
    if (saved) {
        [saved getValue:&requested size:sizeof(requested)];
    } else {
        requested = link.preferredFrameRateRange;
        Remember(link, requested);
    }
    CAFrameRateRange target = gFrameCap > 0 ? ClampRange(requested, (float)gFrameCap) : requested;
    gSetRange(link, @selector(setPreferredFrameRateRange:), target);
}

static void Track(CADisplayLink *link) {
    @synchronized ([CADisplayLink class]) {
        if (!gLinks) gLinks = [NSHashTable weakObjectsHashTable];
        [gLinks addObject:link];
    }
}

static void InstallFrameCap(void) {
    if (@available(iOS 15.0, *)) {
        Class cls = [CADisplayLink class];
        Method rangeMethod = class_getInstanceMethod(cls, @selector(setPreferredFrameRateRange:));
        Method fpsMethod = class_getInstanceMethod(cls, @selector(setPreferredFramesPerSecond:));
        Method addMethod = class_getInstanceMethod(cls, @selector(addToRunLoop:forMode:));
        if (!rangeMethod || !fpsMethod || !addMethod) {
            NXStatusSet(@"frameCap", @"no-methods");
            return;
        }
        gSetRange = (SetRangeIMP)method_getImplementation(rangeMethod);
        gSetFPS = (SetFPSIMP)method_getImplementation(fpsMethod);
        gAddToRunLoop = (AddToRunLoopIMP)method_getImplementation(addMethod);

        method_setImplementation(rangeMethod, imp_implementationWithBlock(^(CADisplayLink *link, CAFrameRateRange range) {
            Remember(link, range);
            gSetRange(link, @selector(setPreferredFrameRateRange:), gFrameCap > 0 ? ClampRange(range, (float)gFrameCap) : range);
        }));
        method_setImplementation(fpsMethod, imp_implementationWithBlock(^(CADisplayLink *link, NSInteger fps) {
            if (gFrameCap <= 0) {
                gSetFPS(link, @selector(setPreferredFramesPerSecond:), fps);
                return;
            }
            // 古い書き方で頼まれたときも、範囲として上限をかける（0 は「おまかせ」）
            CAFrameRateRange range = fps > 0 ? CAFrameRateRangeMake((float)fps, (float)fps, (float)fps) : CAFrameRateRangeDefault;
            Remember(link, range);
            gSetRange(link, @selector(setPreferredFrameRateRange:), ClampRange(range, (float)gFrameCap));
        }));
        method_setImplementation(addMethod, imp_implementationWithBlock(^(CADisplayLink *link, NSRunLoop *runLoop, NSRunLoopMode mode) {
            Track(link);
            if (gFrameCap > 0) ApplyCap(link);
            gAddToRunLoop(link, @selector(addToRunLoop:forMode:), runLoop, mode);
        }));
        NXStatusSet(@"frameCap", gFrameCap > 0 ? [NSString stringWithFormat:@"%ld", (long)gFrameCap] : @"off");
    } else {
        NXStatusSet(@"frameCap", @"old-ios");
    }
}

static NSUInteger SetFrameCap(NSInteger fps) {
    gFrameCap = fps > 0 ? MAX(30, MIN(fps, 120)) : 0;
    [[NSUserDefaults standardUserDefaults] setInteger:gFrameCap forKey:kFrameCapKey];
    NXStatusSet(@"frameCap", gFrameCap > 0 ? [NSString stringWithFormat:@"%ld", (long)gFrameCap] : @"off");
    if (!gSetRange) return 0;
    NSArray<CADisplayLink *> *links;
    @synchronized ([CADisplayLink class]) {
        links = gLinks.allObjects ?: @[];
    }
    if (@available(iOS 15.0, *)) {
        for (CADisplayLink *link in links) ApplyCap(link);
    }
    return links.count;
}

// ---- 電池 ----

static NSDictionary *PowerState(void) {
    UIDevice *device = [UIDevice currentDevice];
    BOOL wasMonitoring = device.batteryMonitoringEnabled;
    device.batteryMonitoringEnabled = YES;
    float level = device.batteryLevel;
    UIDeviceBatteryState state = device.batteryState;
    device.batteryMonitoringEnabled = wasMonitoring;
    NSString *stateName = state == UIDeviceBatteryStateCharging ? @"charging" : state == UIDeviceBatteryStateFull ? @"full" : state == UIDeviceBatteryStateUnplugged ? @"unplugged" : @"unknown";
    NSProcessInfoThermalState thermal = [NSProcessInfo processInfo].thermalState;
    NSString *thermalName = thermal == NSProcessInfoThermalStateNominal ? @"nominal" : thermal == NSProcessInfoThermalStateFair ? @"fair" : thermal == NSProcessInfoThermalStateSerious ? @"serious" : @"critical";
    return @{
        @"level": @(level),
        @"state": stateName,
        @"lowPower": @([NSProcessInfo processInfo].lowPowerModeEnabled),
        @"thermal": thermalName,
        @"screenMax": @([UIScreen mainScreen].maximumFramesPerSecond),
        @"frameCap": @(gFrameCap),
    };
}

BOOL NXHandleDeviceCommand(NSString *action, NSDictionary *command) {
    static NSSet<NSString *> *actions;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ actions = [NSSet setWithArray:@[@"setShortcuts", @"takeShortcut", @"powerState", @"setFrameCap"]]; });
    if (![actions containsObject:action]) return NO;
    gEventsReady = YES;
    NSString *requestId = [command[@"id"] description];
    NSDictionary *payload = [command[@"payload"] isKindOfClass:[NSDictionary class]] ? command[@"payload"] : @{};
    if ([action isEqualToString:@"setShortcuts"]) {
        SetShortcuts([payload[@"items"] isKindOfClass:[NSArray class]] ? payload[@"items"] : @[]);
        Reply(requestId, @{@"ok": @YES});
        return YES;
    }
    if ([action isEqualToString:@"takeShortcut"]) {
        NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
        NSDictionary *pending = [defaults dictionaryForKey:kPendingKey];
        [defaults removeObjectForKey:kPendingKey];
        Reply(requestId, pending ? @{@"ok": @YES, @"shortcut": pending} : @{@"ok": @YES});
        return YES;
    }
    if ([action isEqualToString:@"setFrameCap"]) {
        NSInteger fps = [payload[@"fps"] respondsToSelector:@selector(integerValue)] ? [payload[@"fps"] integerValue] : 0;
        NSUInteger links = SetFrameCap(fps);
        Reply(requestId, @{
            @"ok": gSetRange ? @YES : @NO,
            @"cap": @(gFrameCap),
            @"screenMax": @([UIScreen mainScreen].maximumFramesPerSecond),
            @"links": @(links),
        });
        return YES;
    }
    if ([action isEqualToString:@"powerState"]) {
        NSMutableDictionary *reply = [PowerState() mutableCopy];
        reply[@"ok"] = @YES;
        Reply(requestId, reply);
        return YES;
    }
    return NO;
}

void NXDeviceBegin(void) {
    // 上限は前回の設定を起動時から使う（Discord が動きを作り始める前にかける）
    gFrameCap = [[NSUserDefaults standardUserDefaults] integerForKey:kFrameCapKey];
    InstallFrameCap();
    HookSceneDelegate();
    [[NSNotificationCenter defaultCenter] addObserverForName:NSProcessInfoPowerStateDidChangeNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *note) {
        Emit(@"power", PowerState());
    }];
}

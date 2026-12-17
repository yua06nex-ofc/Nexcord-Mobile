/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// JS（nexcord.js）から頼まれて、写真を選ぶ・ファイルを共有する・背景の写真を消す・アプリのアイコンを替える（Commands.m から呼ぶ）。
// 結果は NexcordBridge.onNativeResult(id, result) で JS に返す。
// 写真は PHPickerViewController で選ぶ。選んだ 1 枚だけがアプリに渡るので、写真へのアクセスの許可はいらない。

#import <UIKit/UIKit.h>
#import <PhotosUI/PhotosUI.h>
#import <objc/runtime.h>
#import "Nexcord.h"

static const CGFloat kBackgroundMaxSide = 2560;
static const CGFloat kMireiMaxSide = 1536;
static const NSUInteger kShareMaxBytes = 4 * 1024 * 1024;

static void Reply(NSString *requestId, NSDictionary *result) {
    if (!requestId.length) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!NXCallJS(@"onNativeResult", @[requestId, result ?: @{}])) NXLog(@"結果を JS に返せませんでした: %@", requestId);
    });
}

static void ReplyError(NSString *requestId, NSString *message) {
    Reply(requestId, @{@"ok": @NO, @"error": message ?: @"うまくいきませんでした"});
}

static NSURL *BackgroundsDirectory(void) {
    NSURL *directory = [NXDirectory() URLByAppendingPathComponent:@"backgrounds" isDirectory:YES];
    [[NSFileManager defaultManager] createDirectoryAtURL:directory withIntermediateDirectories:YES attributes:nil error:nil];
    return directory;
}

/** 長い辺を maxSide 以下にする（向きは描くときに直る） */
static UIImage *Downscale(UIImage *image, CGFloat maxSide) {
    CGSize size = image.size;
    CGFloat longest = MAX(size.width, size.height);
    if (longest <= 0) return image;
    CGFloat scale = MIN(1.0, maxSide / longest);
    CGSize target = CGSizeMake(floor(size.width * scale), floor(size.height * scale));
    UIGraphicsImageRendererFormat *format = [UIGraphicsImageRendererFormat preferredFormat];
    format.scale = 1;
    format.opaque = YES;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:target format:format];
    return [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
        [[UIColor blackColor] setFill];
        UIRectFill(CGRectMake(0, 0, target.width, target.height));
        [image drawInRect:CGRectMake(0, 0, target.width, target.height)];
    }];
}

static void FinishPick(NSString *requestId, NSString *purpose, UIImage *image) {
    BOOL forMirei = [purpose isEqualToString:@"mirei"];
    UIImage *small = Downscale(image, forMirei ? kMireiMaxSide : kBackgroundMaxSide);
    NSData *jpeg = UIImageJPEGRepresentation(small, forMirei ? 0.8 : 0.88);
    if (!jpeg) {
        ReplyError(requestId, @"画像を JPEG にできませんでした");
        return;
    }
    NSMutableDictionary *result = [@{
        @"ok": @YES,
        @"width": @(small.size.width),
        @"height": @(small.size.height),
        @"bytes": @(jpeg.length),
    } mutableCopy];
    if (forMirei) {
        result[@"base64"] = [jpeg base64EncodedStringWithOptions:0];
    } else {
        NSString *name = [NSString stringWithFormat:@"%@.jpg", [NSUUID UUID].UUIDString.lowercaseString];
        NSURL *file = [BackgroundsDirectory() URLByAppendingPathComponent:name];
        NSError *error = nil;
        if (![jpeg writeToURL:file options:NSDataWritingAtomic error:&error]) {
            ReplyError(requestId, error.localizedDescription ?: @"写真を保存できませんでした");
            return;
        }
        result[@"name"] = name;
        result[@"path"] = file.path;
    }
    Reply(requestId, result);
}

@interface NXPickerDelegate : NSObject <PHPickerViewControllerDelegate>
@property (nonatomic, copy) NSString *requestId;
@property (nonatomic, copy) NSString *purpose;
@end

// 選び終わるまで持っておく（PHPickerViewController の delegate は弱い参照のため）
static NXPickerDelegate *gPicker;

@implementation NXPickerDelegate
- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)results {
    [picker dismissViewControllerAnimated:YES completion:nil];
    NSString *requestId = self.requestId;
    NSString *purpose = self.purpose;
    if (gPicker == self) gPicker = nil;

    NSItemProvider *provider = results.firstObject.itemProvider;
    if (!provider) {
        Reply(requestId, @{@"ok": @NO, @"cancelled": @YES});
        return;
    }
    if (![provider canLoadObjectOfClass:[UIImage class]]) {
        ReplyError(requestId, @"この写真は画像として読めませんでした");
        return;
    }
    [provider loadObjectOfClass:[UIImage class] completionHandler:^(id<NSItemProviderReading> object, NSError *error) {
        UIImage *image = [(NSObject *)object isKindOfClass:[UIImage class]] ? (UIImage *)object : nil;
        if (!image) {
            ReplyError(requestId, error.localizedDescription ?: @"写真を読めませんでした");
            return;
        }
        // 縮める処理は重いので、メインの外で行う
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
            FinishPick(requestId, purpose, image);
        });
    }];
}
@end

static void PickImage(NSString *requestId, NSString *purpose) {
    UIViewController *top = NXTopViewController();
    if (!top) {
        ReplyError(requestId, @"画面が見つかりませんでした");
        return;
    }
    // 前の選択が終わっていなければ、取り消したことにする
    if (gPicker) Reply(gPicker.requestId, @{@"ok": @NO, @"cancelled": @YES});

    PHPickerConfiguration *config = [[PHPickerConfiguration alloc] init];
    config.filter = [PHPickerFilter imagesFilter];
    config.selectionLimit = 1;
    config.preferredAssetRepresentationMode = PHPickerConfigurationAssetRepresentationModeCompatible;
    PHPickerViewController *picker = [[PHPickerViewController alloc] initWithConfiguration:config];
    gPicker = [NXPickerDelegate new];
    gPicker.requestId = requestId;
    gPicker.purpose = purpose ?: @"background";
    picker.delegate = gPicker;
    [top presentViewController:picker animated:YES completion:nil];
}

/** ファイル名に使えない文字を除く。拡張子は残す */
static NSString *SafeName(NSString *name) {
    NSCharacterSet *bad = [NSCharacterSet characterSetWithCharactersInString:@"/\\:?%*|\"<>\n\r\t"];
    NSString *clean = [[(name ?: @"") componentsSeparatedByCharactersInSet:bad] componentsJoinedByString:@"_"];
    clean = [clean stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]];
    while ([clean hasPrefix:@"."]) clean = [clean substringFromIndex:1];
    if (clean.length > 80) clean = [clean substringFromIndex:clean.length - 80];
    return clean.length ? clean : @"nexcord.txt";
}

static void ShareFile(NSString *requestId, NSString *name, NSString *base64) {
    NSData *data = base64.length ? [[NSData alloc] initWithBase64EncodedString:base64 options:0] : nil;
    if (!data) {
        ReplyError(requestId, @"ファイルの中身を読めませんでした");
        return;
    }
    if (data.length > kShareMaxBytes) {
        ReplyError(requestId, @"ファイルが大きすぎます");
        return;
    }
    UIViewController *top = NXTopViewController();
    if (!top) {
        ReplyError(requestId, @"画面が見つかりませんでした");
        return;
    }
    // 共有するファイルは一時フォルダに置く（前回のものは消す）
    NSFileManager *files = [NSFileManager defaultManager];
    NSURL *directory = [[NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES] URLByAppendingPathComponent:@"NexcordShare" isDirectory:YES];
    [files removeItemAtURL:directory error:nil];
    [files createDirectoryAtURL:directory withIntermediateDirectories:YES attributes:nil error:nil];
    NSURL *file = [directory URLByAppendingPathComponent:SafeName(name)];
    NSError *error = nil;
    if (![data writeToURL:file options:NSDataWritingAtomic error:&error]) {
        ReplyError(requestId, error.localizedDescription ?: @"ファイルを書けませんでした");
        return;
    }

    UIActivityViewController *sheet = [[UIActivityViewController alloc] initWithActivityItems:@[file] applicationActivities:nil];
    sheet.completionWithItemsHandler = ^(UIActivityType activityType, BOOL completed, NSArray *returnedItems, NSError *activityError) {
        Reply(requestId, @{
            @"ok": @(completed),
            @"cancelled": @(!completed && !activityError),
            @"activity": activityType ?: @"",
            @"error": activityError.localizedDescription ?: @"",
        });
    };
    UIPopoverPresentationController *popover = sheet.popoverPresentationController;
    if (popover) {
        popover.sourceView = top.view;
        popover.sourceRect = CGRectMake(CGRectGetMidX(top.view.bounds), CGRectGetMidY(top.view.bounds), 1, 1);
        popover.permittedArrowDirections = 0;
    }
    [top presentViewController:sheet animated:YES completion:nil];
}

static void DeleteBackground(NSString *requestId, NSString *name) {
    // backgrounds の中のファイルだけを消す（/ や .. を含む名前は受け付けない）
    if (!name.length || [name containsString:@"/"] || [name containsString:@".."]) {
        ReplyError(requestId, @"消せない名前です");
        return;
    }
    NSURL *file = [BackgroundsDirectory() URLByAppendingPathComponent:name];
    NSError *error = nil;
    BOOL ok = [[NSFileManager defaultManager] removeItemAtURL:file error:&error];
    Reply(requestId, ok ? @{@"ok": @YES} : @{@"ok": @NO, @"error": error.localizedDescription ?: @"消せませんでした"});
}

// ---- アプリのアイコン ----
// Discord は起動のたびに、自分の設定（アカウントの「アプリのアイコン」）のアイコンへ戻そうとする。
// そのままだと Nexcord で選んだアイコンが戻されるので、Nexcord で選んでいる間は：
//   ・Discord が前と同じアイコンを頼んできたら（起動のときの戻し）、替えずに「替えた」と返す
//   ・Discord の画面で別のアイコンを選んだら（使う人が選び直した）、Nexcord の選択をやめて Discord に従う
//   ・Discord が今のアイコンを読むときは、Discord が最後に頼んだものを見せる（戻しを繰り返させない）

/** Nexcord で選んだアイコン（NexcordAlt-… か、最初のアイコンなら primary）。Nexcord で選んでいなければ無い */
static NSString *const kChosenIconKey = @"nexcord.appIcon.chosen";
/** Discord が最後に頼んだアイコン（最初のアイコンなら空の文字） */
static NSString *const kDiscordIconKey = @"nexcord.appIcon.discord";

typedef void (*SetIconIMP)(id, SEL, NSString *, void (^)(NSError *));
typedef NSString *(*IconNameIMP)(id, SEL);
static SetIconIMP gSetIcon;
static IconNameIMP gIconName;
static BOOL gOwnIconCall;

static NSString *ChosenIcon(void) {
    NSString *chosen = [[NSUserDefaults standardUserDefaults] stringForKey:kChosenIconKey];
    return chosen.length ? chosen : nil;
}

NSString *NXChosenAppIcon(void) {
    return ChosenIcon() ?: @"";
}

/** 本当に今のアイコン（Discord に見せる前の値） */
static NSString *RealIconName(UIApplication *app) {
    return gIconName ? gIconName(app, @selector(alternateIconName)) : app.alternateIconName;
}

static void InstallIconGuard(void) {
    Class cls = [UIApplication class];
    Method setMethod = class_getInstanceMethod(cls, @selector(setAlternateIconName:completionHandler:));
    Method nameMethod = class_getInstanceMethod(cls, @selector(alternateIconName));
    if (!setMethod || !nameMethod) {
        NXStatusSet(@"appIcon", @"no-methods");
        return;
    }
    gSetIcon = (SetIconIMP)method_getImplementation(setMethod);
    gIconName = (IconNameIMP)method_getImplementation(nameMethod);

    method_setImplementation(setMethod, imp_implementationWithBlock(^(UIApplication *app, NSString *name, void (^done)(NSError *)) {
        NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
        if (gOwnIconCall || !ChosenIcon()) {
            if (!gOwnIconCall) [defaults setObject:(name ?: @"") forKey:kDiscordIconKey];
            gSetIcon(app, @selector(setAlternateIconName:completionHandler:), name, done);
            return;
        }
        NSString *requested = name ?: @"";
        NSString *previous = [defaults stringForKey:kDiscordIconKey];
        if (!previous || [previous isEqualToString:requested]) {
            // 起動のときの戻し：替えない
            [defaults setObject:requested forKey:kDiscordIconKey];
            NXStatusSet(@"appIcon", [NSString stringWithFormat:@"kept (Discord asked %@)", requested.length ? requested : @"primary"]);
            if (done) dispatch_async(dispatch_get_main_queue(), ^{ done(nil); });
            return;
        }
        // Discord の画面で選び直した：Discord に従う
        [defaults removeObjectForKey:kChosenIconKey];
        [defaults setObject:requested forKey:kDiscordIconKey];
        NXStatusSet(@"appIcon", @"discord");
        gSetIcon(app, @selector(setAlternateIconName:completionHandler:), name, done);
    }));
    method_setImplementation(nameMethod, imp_implementationWithBlock(^NSString *(UIApplication *app) {
        if (!ChosenIcon()) return gIconName(app, @selector(alternateIconName));
        NSString *previous = [[NSUserDefaults standardUserDefaults] stringForKey:kDiscordIconKey];
        return previous.length ? previous : nil;
    }));
    NXStatusSet(@"appIcon", ChosenIcon() ? [NSString stringWithFormat:@"guard %@", ChosenIcon()] : @"guard");
}

/** Nexcord で選んだアイコンが、知らないうちに替わっていたら戻す（起動のあと 1 回） */
static void RestoreChosenIcon(void) {
    NSString *chosen = ChosenIcon();
    UIApplication *app = [UIApplication sharedApplication];
    if (!chosen || !app.supportsAlternateIcons || !gSetIcon) return;
    NSString *wanted = [chosen isEqualToString:@"primary"] ? nil : chosen;
    NSString *real = RealIconName(app);
    if ((wanted == nil && real == nil) || [wanted isEqualToString:real]) return;
    gOwnIconCall = YES;
    gSetIcon(app, @selector(setAlternateIconName:completionHandler:), wanted, ^(NSError *error) {
        NXStatusSet(@"appIcon", error ? @"restore-failed" : @"restored");
    });
    gOwnIconCall = NO;
}

void NXMediaBegin(void) {
    InstallIconGuard();
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(4 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if ([UIApplication sharedApplication].applicationState == UIApplicationStateActive) RestoreChosenIcon();
    });
}

static void SetAppIcon(NSString *requestId, NSString *name) {
    UIApplication *app = [UIApplication sharedApplication];
    if (!app.supportsAlternateIcons) {
        ReplyError(requestId, @"この IPA はアイコンの切り替えに対応していません");
        return;
    }
    // Nexcord のアイコンだけを受け付ける（空ならいちばん最初のアイコンに戻す）
    if (name.length && ![name hasPrefix:@"NexcordAlt-"]) {
        ReplyError(requestId, @"知らないアイコンです");
        return;
    }
    NSString *wanted = name.length ? name : nil;
    void (^finish)(NSError *) = ^(NSError *error) {
        if (!error) [[NSUserDefaults standardUserDefaults] setObject:(wanted ?: @"primary") forKey:kChosenIconKey];
        Reply(requestId, error ? @{@"ok": @NO, @"error": error.localizedDescription ?: @"切り替えられませんでした"} : @{@"ok": @YES});
    };
    // 同じアイコンなら iOS は何もしないので、選んだことだけを残す
    NSString *real = RealIconName(app);
    if ((wanted == nil && real == nil) || [wanted isEqualToString:real]) {
        finish(nil);
        return;
    }
    gOwnIconCall = YES;
    if (gSetIcon) gSetIcon(app, @selector(setAlternateIconName:completionHandler:), wanted, finish);
    else [app setAlternateIconName:wanted completionHandler:finish];
    gOwnIconCall = NO;
}

BOOL NXHandleMediaCommand(NSString *action, NSDictionary *command) {
    NSString *requestId = [command[@"id"] description];
    id payload = command[@"payload"];
    NSDictionary *options = [payload isKindOfClass:[NSDictionary class]] ? payload : @{};
    NSString *(^text)(NSString *) = ^NSString *(NSString *key) {
        id value = options[key];
        return [value isKindOfClass:[NSString class]] ? value : nil;
    };
    if ([action isEqualToString:@"pickImage"]) {
        PickImage(requestId, text(@"purpose"));
        return YES;
    }
    if ([action isEqualToString:@"shareFile"]) {
        ShareFile(requestId, text(@"name"), text(@"base64"));
        return YES;
    }
    if ([action isEqualToString:@"setAppIcon"]) {
        SetAppIcon(requestId, text(@"name"));
        return YES;
    }
    if ([action isEqualToString:@"deleteBackground"]) {
        DeleteBackground(requestId, text(@"name"));
        return YES;
    }
    return NO;
}

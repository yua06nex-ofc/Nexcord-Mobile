/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 復旧メニュー。iPhone を振ると開く。Nexcord の JS が壊れていても使えるように、ネイティブだけで作る。

#import <UIKit/UIKit.h>
#import "Nexcord.h"

@interface RCTCxxBridge : NSObject
- (void)reload;
@end

extern __weak id NXCurrentBridge;

static UIViewController *TopViewController(void) {
    UIWindow *window = nil;
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        for (UIWindow *candidate in ((UIWindowScene *)scene).windows) {
            if (candidate.isKeyWindow) { window = candidate; break; }
        }
        if (window) break;
    }
    UIViewController *top = window.rootViewController;
    while (top.presentedViewController) top = top.presentedViewController;
    return top;
}

UIViewController *NXTopViewController(void) {
    return TopViewController();
}

void NXReloadApp(void) {
    // 自分で選んだ再起動は「起動に失敗した」と数えない（数えると、すぐに再起動を重ねただけでセーフモードになる）
    NXMarkBootHealthy();
    id bridge = NXCurrentBridge;
    if ([bridge respondsToSelector:@selector(reload)]) {
        [bridge reload];
    } else {
        // 再読み込みできないときはアプリを閉じる。次に開いたときに反映される
        exit(0);
    }
}

void NXShowRecoveryMenu(void) {
    dispatch_async(dispatch_get_main_queue(), ^{
        UIViewController *top = TopViewController();
        if (!top || [top isKindOfClass:[UIAlertController class]]) return;

        NSString *message = [NSString stringWithFormat:@"NexcordTweak %s\n%@\n調子が悪いときに使います。", NX_VERSION, NXStatusSummary()];
        UIAlertController *menu = [UIAlertController alertControllerWithTitle:@"Nexcord 復旧メニュー"
                                                                      message:message
                                                               preferredStyle:UIAlertControllerStyleActionSheet];

        if ([NXStatusGet(@"script") isEqualToString:@"done"] && [NXStatusGet(@"path") isEqualToString:@"bridgeless"]) {
            [menu addAction:[UIAlertAction actionWithTitle:@"Nexcord の設定を開く" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
                NXCallJS(@"openSettings", @[]);
            }]];
            if (NXEventsReady()) {
                [menu addAction:[UIAlertAction actionWithTitle:@"サーバー・チャンネル・DM の整理" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
                    NXCallJS(@"onNativeEvent", @[@"openNavigator", @{}]);
                }]];
            }
        }
        [menu addAction:[UIAlertAction actionWithTitle:@"セーフモードで再起動" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            NXSetSafeModeNextLaunch(YES);
            NXReloadApp();
        }]];
        [menu addAction:[UIAlertAction actionWithTitle:@"nexcord.js を取り直して再起動" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            NXClearBundleCache();
            NXReloadApp();
        }]];
        [menu addAction:[UIAlertAction actionWithTitle:@"診断情報を表示して再起動" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            NXRequestDiagnosticsNextLaunch();
            NXReloadApp();
        }]];
        [menu addAction:[UIAlertAction actionWithTitle:@"再起動" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            NXReloadApp();
        }]];
        [menu addAction:[UIAlertAction actionWithTitle:@"閉じる" style:UIAlertActionStyleCancel handler:nil]];

        // iPad ではアクションシートに表示位置が必要
        menu.popoverPresentationController.sourceView = top.view;
        menu.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(top.view.bounds), CGRectGetMidY(top.view.bounds), 1, 1);
        menu.popoverPresentationController.permittedArrowDirections = 0;

        [top presentViewController:menu animated:YES completion:nil];
    });
}

// 3 本の指で長押しして復旧メニューを開く。振るのが難しいときのため。
// Discord の操作を邪魔しないよう、ほかのジェスチャーと同時に動かし、タッチも横取りしない。
@interface NXMenuGestureTarget : NSObject <UIGestureRecognizerDelegate>
@end

@implementation NXMenuGestureTarget
- (void)handle:(UILongPressGestureRecognizer *)gesture {
    if (gesture.state == UIGestureRecognizerStateBegan) NXShowRecoveryMenu();
}
- (BOOL)gestureRecognizer:(UIGestureRecognizer *)g shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)other {
    return YES;
}
@end

void NXAttachMenuGesture(UIWindow *window) {
    static NXMenuGestureTarget *target;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ target = [NXMenuGestureTarget new]; });
    for (UIGestureRecognizer *g in window.gestureRecognizers) {
        if (g.delegate == target) return;
    }
    UILongPressGestureRecognizer *press = [[UILongPressGestureRecognizer alloc] initWithTarget:target action:@selector(handle:)];
    press.numberOfTouchesRequired = 3;
    press.minimumPressDuration = 0.8;
    press.cancelsTouchesInView = NO;
    press.delaysTouchesBegan = NO;
    press.delaysTouchesEnded = NO;
    press.delegate = target;
    [window addGestureRecognizer:press];
}

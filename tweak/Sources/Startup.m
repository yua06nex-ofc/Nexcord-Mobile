/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 起動アニメーション。Windows 版（src/nexcord/startup）と同じ流れにする。
//   intro を 1 回 → 準備ができるまで loop → 準備ができたら今の loop を見届けてフェードアウト
// 動画は Nexcord の assets/animations/mobile（縦長 1080x2340、音声なし。Nexcord-Axiethic-Startup の Nexcord-Mobile から切り出し）。
// Discord の画面とは別の UIWindow に出すので、React Native には一切触れない。
// タップで飛ばせる。「視差効果を減らす」がオンのときと、設定でオフにしたときは出さない。

#import <UIKit/UIKit.h>
#import <AVFoundation/AVFoundation.h>
#import "Nexcord.h"

static const NSTimeInterval kMaxDuration = 30.0;
static const NSTimeInterval kFadeDuration = 0.4;
/** Discord の JS を読み終えてから、最初の画面が描かれるまでの目安 */
static const NSTimeInterval kReadyAfterBundle = 2.5;

@interface NXStartupController : UIViewController
@property (nonatomic, strong) AVQueuePlayer *player;
@property (nonatomic, strong) AVPlayerLooper *looper;
@property (nonatomic, strong) AVPlayerLayer *playerLayer;
@property (nonatomic, strong) UILabel *stageLabel;
@property (nonatomic, strong) NSURL *loopURL;
@property (nonatomic) BOOL inLoop;
@property (nonatomic) BOOL ready;
@property (nonatomic) BOOL finished;
@property (nonatomic, copy) void (^onFinish)(void);
@end

static UIWindow *gStartupWindow;
static NXStartupController *gStartupController;
static NSString *gPendingStage;

static NSString *StageText(NSString *stage) {
    if ([stage isEqualToString:@"connecting"]) return @"Discord に接続中…";
    if ([stage isEqualToString:@"ready"]) return @"準備ができました！";
    return @"Nexcord を読み込み中…";
}

@implementation NXStartupController

- (BOOL)prefersStatusBarHidden { return YES; }

- (void)viewDidLoad {
    [super viewDidLoad];
    // 動画の 1 コマ目の端の色。動画の端と背景の境目が見えないようにする
    self.view.backgroundColor = [UIColor colorWithRed:0x08 / 255.0 green:0x0f / 255.0 blue:0x26 / 255.0 alpha:1];

    self.player = [AVQueuePlayer queuePlayerWithItems:@[]];
    self.player.muted = YES;
    self.player.preventsDisplaySleepDuringVideoPlayback = NO;
    self.playerLayer = [AVPlayerLayer playerLayerWithPlayer:self.player];
    self.playerLayer.videoGravity = AVLayerVideoGravityResizeAspectFill;
    [self.view.layer addSublayer:self.playerLayer];

    self.stageLabel = [UILabel new];
    self.stageLabel.textColor = [UIColor colorWithWhite:1 alpha:0.85];
    self.stageLabel.font = [UIFont systemFontOfSize:15 weight:UIFontWeightMedium];
    self.stageLabel.textAlignment = NSTextAlignmentCenter;
    self.stageLabel.text = StageText(gPendingStage);
    [self.view addSubview:self.stageLabel];

    UILabel *hint = [UILabel new];
    hint.tag = 1;
    hint.text = @"タップでスキップ";
    hint.textColor = [UIColor colorWithWhite:1 alpha:0.45];
    hint.font = [UIFont systemFontOfSize:12];
    hint.textAlignment = NSTextAlignmentCenter;
    [self.view addSubview:hint];

    [self.view addGestureRecognizer:[[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(finish)]];
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGRect bounds = self.view.bounds;
    self.playerLayer.frame = bounds;
    // 動画の下のほう（高さの 85% から下）には、Axiethic・NEX のロゴと著作権の表示がある。
    // 文字はその上の、波だけが流れているところ（高さの 74% あたり）に置いて、重ならないようにする
    CGFloat top = bounds.size.height * 0.74;
    self.stageLabel.frame = CGRectMake(16, top, bounds.size.width - 32, 24);
    [self.view viewWithTag:1].frame = CGRectMake(16, top + 28, bounds.size.width - 32, 18);
}

- (void)startWithIntro:(NSURL *)intro loop:(NSURL *)loop {
    self.loopURL = loop;
    if (intro) {
        AVPlayerItem *item = [AVPlayerItem playerItemWithURL:intro];
        [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(introEnded:) name:AVPlayerItemDidPlayToEndTimeNotification object:item];
        [self.player insertItem:item afterItem:nil];
        [self.player play];
    } else {
        [self startLoop];
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kMaxDuration * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ [self finish]; });
}

- (void)introEnded:(NSNotification *)note {
    [[NSNotificationCenter defaultCenter] removeObserver:self name:AVPlayerItemDidPlayToEndTimeNotification object:note.object];
    if (self.ready || !self.loopURL) [self finish];
    else [self startLoop];
}

- (void)startLoop {
    if (!self.loopURL) return [self finish];
    self.inLoop = YES;
    AVPlayerItem *template = [AVPlayerItem playerItemWithURL:self.loopURL];
    self.looper = [AVPlayerLooper playerLooperWithPlayer:self.player templateItem:template];
    [self.player play];
}

- (void)markReady {
    if (self.ready) return;
    self.ready = YES;
    self.stageLabel.text = StageText(@"ready");
    if (!self.inLoop) return; // intro の途中なら、intro が終わったところで閉じる
    // 今の loop を最後まで見せてから閉じる
    [self.looper disableLooping];
    CMTime remaining = CMTimeSubtract(self.player.currentItem.duration, self.player.currentTime);
    NSTimeInterval wait = CMTIME_IS_NUMERIC(remaining) ? MIN(MAX(CMTimeGetSeconds(remaining), 0), 3.0) : 0.5;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(wait * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ [self finish]; });
}

- (void)finish {
    if (self.finished) return;
    self.finished = YES;
    [UIView animateWithDuration:kFadeDuration animations:^{
        self.view.window.alpha = 0;
    } completion:^(BOOL done) {
        [self.player pause];
        [self.looper disableLooping];
        self.looper = nil;
        [self.player removeAllItems];
        [[NSNotificationCenter defaultCenter] removeObserver:self];
        if (self.onFinish) self.onFinish();
    }];
}

@end

static BOOL StartupEnabled(void) {
    if (UIAccessibilityIsReduceMotionEnabled()) return NO;
    // JS の設定（api/settings.ts、NSUserDefaults の nexcord.settings）に startupAnimation: false があれば出さない
    NSString *raw = [[NSUserDefaults standardUserDefaults] stringForKey:@"nexcord.settings"];
    if (raw.length) {
        NSDictionary *settings = [NSJSONSerialization JSONObjectWithData:[raw dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
        if ([settings isKindOfClass:[NSDictionary class]] && [settings[@"startupAnimation"] isEqual:@NO]) return NO;
    }
    return YES;
}

static void ShowInScene(UIWindowScene *scene) {
    if (gStartupWindow || !scene) return;
    NSBundle *resources = NXResourceBundle();
    NSURL *intro = [resources URLForResource:@"intro" withExtension:@"mp4" subdirectory:@"startup"];
    NSURL *loop = [resources URLForResource:@"loop" withExtension:@"mp4" subdirectory:@"startup"];
    if (!intro && !loop) {
        NXLog(@"起動アニメーションの動画が見つかりません");
        return;
    }

    gStartupController = [NXStartupController new];
    gStartupWindow = [[UIWindow alloc] initWithWindowScene:scene];
    gStartupWindow.windowLevel = UIWindowLevelNormal + 10;
    gStartupWindow.rootViewController = gStartupController;
    gStartupWindow.hidden = NO; // キーウィンドウにはしない（Discord の入力を奪わない）
    gStartupController.onFinish = ^{
        gStartupWindow.hidden = YES;
        gStartupWindow = nil;
        gStartupController = nil;
    };
    [gStartupController startWithIntro:intro loop:loop];
}

void NXStartupBegin(void) {
    if (!StartupEnabled()) return;
    gPendingStage = @"loading";

    // シーンができたらすぐに出す
    __block id observer = [[NSNotificationCenter defaultCenter] addObserverForName:UISceneWillConnectNotification object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *note) {
        if (![note.object isKindOfClass:[UIWindowScene class]]) return;
        [[NSNotificationCenter defaultCenter] removeObserver:observer];
        // シーンの準備が終わってから（Discord が自分のウィンドウを作った後）出す
        dispatch_async(dispatch_get_main_queue(), ^{ ShowInScene((UIWindowScene *)note.object); });
    }];

    // React Native が最初の画面を描いた合図
    [[NSNotificationCenter defaultCenter] addObserverForName:@"RCTContentDidAppearNotification" object:nil queue:[NSOperationQueue mainQueue] usingBlock:^(NSNotification *note) {
        NXStartupSetStage(@"ready");
    }];
}

void NXStartupSetStage(NSString *stage) {
    dispatch_async(dispatch_get_main_queue(), ^{
        if ([stage isEqualToString:@"bundleLoaded"]) {
            // Discord の JS を読み終えた。最初の画面が描かれるまで少し待ってから閉じ始める
            if (![gPendingStage isEqualToString:@"ready"]) {
                gPendingStage = @"connecting";
                gStartupController.stageLabel.text = StageText(@"connecting");
            }
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kReadyAfterBundle * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                NXStartupSetStage(@"ready");
            });
            return;
        }
        gPendingStage = stage;
        if ([stage isEqualToString:@"ready"]) [gStartupController markReady];
        else gStartupController.stageLabel.text = StageText(stage);
    });
}

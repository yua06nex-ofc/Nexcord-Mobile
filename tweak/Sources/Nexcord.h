/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

#import <Foundation/Foundation.h>

@class UIWindow;
@class UIViewController;

#define NX_DISCORD_BUNDLE_ID @"com.hammerandchisel.discord"
#define NX_UPDATE_URL @"https://github.com/yua06nex-ofc/Nexcord-Mobile/releases/latest/download/nexcord.js"

#ifndef NX_VERSION
#define NX_VERSION "0.0.0"
#endif

void NXLog(NSString *format, ...) NS_FORMAT_FUNCTION(1, 2);

/** Documents/Nexcord（なければ作る） */
NSURL *NXDirectory(void);

/** NexcordResources.bundle の場所（脱獄環境と、IPA に組み込んだ場合の両方） */
NSBundle *NXResourceBundle(void);

// 起動の記録とセーフモード（Boot.m）
typedef NS_ENUM(NSInteger, NXSafeReason) {
    NXSafeReasonNone = 0,
    NXSafeReasonManual,
    NXSafeReasonCrashes,
};

/** 起動開始を記録し、今回セーフモードで起動するべきかを返す */
NXSafeReason NXBeginBoot(void);
/** 起動が落ち着いたら呼ぶ。連続失敗の数を 0 に戻す */
void NXMarkBootHealthy(void);
/** 次回の起動をセーフモードにするか */
void NXSetSafeModeNextLaunch(BOOL enabled);

// JS の読み込み（Loader.m）
/** nexcord.js を返す。更新を確かめ、だめならキャッシュ、それもなければ同梱版 */
NSData *NXLoadBundle(NSString **source);
/** キャッシュを消して、次回は取り直す */
void NXClearBundleCache(void);
/** nexcord.js の前に実行する短い JS（ネイティブ側の情報を渡す） */
NSData *NXPreamble(NXSafeReason safe, NSString *bundleSource, NSString *path, NSString *diagnosticsReason);
/** 次の起動で診断情報を表示させる */
void NXRequestDiagnosticsNextLaunch(void);
/** 今回の起動で診断情報を出す理由。頼まれていたら @"requested"、nexcord.js が入れ替わったら @"updated"、出さないなら nil */
NSString *NXConsumeDiagnosticsRequest(NSData *bundle);

// JS（nexcord.js の NexcordBridge）を呼ぶ（Tweak.x）
/** 呼べたら YES。新方式（RCTInstance）で起動しているときだけ使える */
BOOL NXCallJS(NSString *method, NSArray *args);

// 今回の起動の状態（Status.m）。復旧メニューに出す
void NXStatusSet(NSString *key, NSString *value);
NSString *NXStatusGet(NSString *key);
NSString *NXStatusSummary(void);

// 起動アニメーション（Startup.m）
/** 起動時に 1 回呼ぶ。設定でオフ、または「視差効果を減らす」がオンなら何もしない */
void NXStartupBegin(void);
/** 起動の進み具合を伝える。@"bundleLoaded"（Discord の JS を読み終えた）/ @"ready" */
void NXStartupSetStage(NSString *stage);

// 復旧メニュー（Menu.m）
void NXShowRecoveryMenu(void);
void NXReloadApp(void);
/** JS からの頼みごと（再読み込みなど）を受け付ける（Commands.m）。起動時に 1 回呼ぶ */
void NXCommandsBegin(void);
/** 頼みごとの結果を JS に返す。NexcordBridge を呼ぶほか、NSUserDefaults（nexcord.results）にも残す（Commands.m） */
void NXReply(NSString *requestId, NSDictionary *result);
/** どこまで進んだかを残す（JS の診断に出る）。NXLog にも書く */
void NXTrace(NSString *format, ...) NS_FORMAT_FUNCTION(1, 2);
/** いちばん上に出ている画面（Menu.m） */
UIViewController *NXTopViewController(void);
/** 写真を選ぶ・ファイルを共有する・背景の写真を消す（Media.m）。その操作なら YES */
BOOL NXHandleMediaCommand(NSString *action, NSDictionary *command);
/** アプリのアイコンを Discord に戻されないようにする。起動時に 1 回呼ぶ */
void NXMediaBegin(void);
/** Nexcord で選んだアイコン（NexcordAlt-… か primary）。選んでいなければ空 */
NSString *NXChosenAppIcon(void);

// 軽量モードのメモリ（Memory.m）
/** アプリがいま使っているメモリ（iOS が数える phys_footprint）。測れなければ 0 */
uint64_t NXMemoryFootprint(void);
/** trimMemory・memoryUsage を扱ったら YES */
BOOL NXHandleMemoryCommand(NSString *action, NSDictionary *command);

// iOS だけの機能（Device.m）
/** ホーム画面のメニューを受け取れるようにし、低電力モードの切り替えを見張る。起動時に 1 回呼ぶ */
void NXDeviceBegin(void);
/** setShortcuts・takeShortcut・powerState・setFrameCap を扱ったら YES */
BOOL NXHandleDeviceCommand(NSString *action, NSDictionary *command);
/** JS が知らせ（onNativeEvent）を受け取れるか */
BOOL NXEventsReady(void);
/** 3 本の指の長押しで復旧メニューを開けるようにする（窓ごとに 1 回） */
void NXAttachMenuGesture(UIWindow *window);

// Liquid Glass（Glass.m）
/** nativeID が nexcord.glass: で始まる View に、ネイティブのガラスを敷けるようにする。起動時に 1 回呼ぶ */
void NXGlassBegin(void);
/** iOS 26 の本物の Liquid Glass（UIGlassEffect）が使えるか */
BOOL NXNativeGlassAvailable(void);
/** これまでに敷いたガラスの数 */
NSInteger NXGlassCount(void);

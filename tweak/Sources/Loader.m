/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

#import "Nexcord.h"

static const NSTimeInterval kUpdateTimeout = 3.0;
static const NSUInteger kMaxBundleSize = 32 * 1024 * 1024;

static NSURL *CacheURL(void) { return [NXDirectory() URLByAppendingPathComponent:@"nexcord.js"]; }
static NSURL *ETagURL(void) { return [NXDirectory() URLByAppendingPathComponent:@"nexcord.etag"]; }

static BOOL LooksLikeBundle(NSData *data) {
    if (data.length == 0 || data.length > kMaxBundleSize) return NO;
    // GitHub のエラーページ（HTML）をつかまないように、先頭が < のものは捨てる
    const char *bytes = data.bytes;
    for (NSUInteger i = 0; i < MIN(data.length, (NSUInteger)64); i++) {
        if (bytes[i] == ' ' || bytes[i] == '\n' || bytes[i] == '\r' || bytes[i] == '\t') continue;
        return bytes[i] != '<';
    }
    return YES;
}

/** 更新を確かめる。新しいものがあればキャッシュを書き換える。最大 kUpdateTimeout 秒待つ */
static void CheckForUpdate(void) {
    NSURL *cache = CacheURL();
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:NX_UPDATE_URL]
                                                           cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                       timeoutInterval:kUpdateTimeout];
    NSString *etag = [NSString stringWithContentsOfURL:ETagURL() encoding:NSUTF8StringEncoding error:nil];
    if (etag.length && [[NSFileManager defaultManager] fileExistsAtPath:cache.path]) [request setValue:etag forHTTPHeaderField:@"If-None-Match"];

    NSURLSessionConfiguration *config = [NSURLSessionConfiguration ephemeralSessionConfiguration];
    config.timeoutIntervalForRequest = kUpdateTimeout;
    config.timeoutIntervalForResource = kUpdateTimeout + 1;
    NSURLSession *session = [NSURLSession sessionWithConfiguration:config];

    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    [[session dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        NSHTTPURLResponse *http = [response isKindOfClass:[NSHTTPURLResponse class]] ? (NSHTTPURLResponse *)response : nil;
        if (error || !http) {
            NXLog(@"更新を確かめられませんでした: %@", error.localizedDescription ?: @"応答なし");
        } else if (http.statusCode == 304) {
            NXLog(@"nexcord.js は最新です");
        } else if (http.statusCode == 200 && LooksLikeBundle(data)) {
            if ([data writeToURL:cache atomically:YES]) {
                NSString *newTag = http.allHeaderFields[@"Etag"] ?: http.allHeaderFields[@"ETag"];
                if (newTag.length) [newTag writeToURL:ETagURL() atomically:YES encoding:NSUTF8StringEncoding error:nil];
                else [[NSFileManager defaultManager] removeItemAtURL:ETagURL() error:nil];
                NXLog(@"nexcord.js を更新しました（%lu バイト）", (unsigned long)data.length);
            }
        } else {
            NXLog(@"更新の取得に失敗しました（HTTP %ld）", (long)http.statusCode);
        }
        dispatch_semaphore_signal(done);
    }] resume];

    dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, (int64_t)((kUpdateTimeout + 1.5) * NSEC_PER_SEC)));
    [session finishTasksAndInvalidate];
}

NSData *NXLoadBundle(NSString **source) {
    CheckForUpdate();

    NSData *cached = [NSData dataWithContentsOfURL:CacheURL()];
    if (LooksLikeBundle(cached)) {
        if (source) *source = @"cache";
        return cached;
    }

    NSString *bundled = [NXResourceBundle() pathForResource:@"nexcord" ofType:@"js"];
    NSData *data = bundled ? [NSData dataWithContentsOfFile:bundled] : nil;
    if (LooksLikeBundle(data)) {
        if (source) *source = @"bundled";
        return data;
    }

    if (source) *source = @"none";
    return nil;
}

void NXClearBundleCache(void) {
    [[NSFileManager defaultManager] removeItemAtURL:CacheURL() error:nil];
    [[NSFileManager defaultManager] removeItemAtURL:ETagURL() error:nil];
}

static NSURL *DiagnosticsFlagURL(void) { return [NXDirectory() URLByAppendingPathComponent:@"diagnostics-next"]; }
static NSURL *FingerprintURL(void) { return [NXDirectory() URLByAppendingPathComponent:@"nexcord.fingerprint"]; }

void NXRequestDiagnosticsNextLaunch(void) {
    [[NSData data] writeToURL:DiagnosticsFlagURL() atomically:YES];
}

NSString *NXConsumeDiagnosticsRequest(NSData *bundle) {
    NSString *reason = nil;
    if ([[NSFileManager defaultManager] fileExistsAtPath:DiagnosticsFlagURL().path]) {
        [[NSFileManager defaultManager] removeItemAtURL:DiagnosticsFlagURL() error:nil];
        reason = @"requested";
    }

    // nexcord.js が入れ替わったら、最初の 1 回は診断を出す
    if (bundle) {
        uint64_t hash = 1469598103934665603ULL;
        const uint8_t *bytes = bundle.bytes;
        for (NSUInteger i = 0; i < bundle.length; i++) hash = (hash ^ bytes[i]) * 1099511628211ULL;
        NSString *fingerprint = [NSString stringWithFormat:@"%lu-%016llx", (unsigned long)bundle.length, hash];
        NSString *previous = [NSString stringWithContentsOfURL:FingerprintURL() encoding:NSUTF8StringEncoding error:nil];
        if (![fingerprint isEqualToString:previous]) {
            [fingerprint writeToURL:FingerprintURL() atomically:YES encoding:NSUTF8StringEncoding error:nil];
            if (!reason) reason = @"updated";
        }
    }
    return reason;
}

NSData *NXPreamble(NXSafeReason safe, NSString *bundleSource, NSString *path, NSString *diagnosticsReason) {
    NSDictionary *info = @{
        @"tweakVersion": @NX_VERSION,
        @"safeMode": @(safe != NXSafeReasonNone),
        @"safeReason": safe == NXSafeReasonCrashes ? @"crashes" : safe == NXSafeReasonManual ? @"manual" : @"",
        @"bundleSource": bundleSource ?: @"",
        @"directory": NXDirectory().path ?: @"",
        @"loadPath": path ?: @"",
        @"showDiagnostics": @(diagnosticsReason != nil),
        @"diagnosticsReason": diagnosticsReason ?: @"",
        // Nexcord で選んだアプリのアイコン（Discord の画面で選び直すと空になる）
        @"appIcon": NXChosenAppIcon(),
        // JS から頼める操作（Commands.m）
        @"commands": @[@"reload", @"menu", @"pickImage", @"shareFile", @"deleteBackground", @"setAppIcon", @"trimMemory", @"memoryUsage", @"setShortcuts", @"takeShortcut", @"powerState", @"setFrameCap"],
        // tweak 0.0.18 から：結果を NSUserDefaults にも残す（results）・進み具合を残す（trace）（Commands.m）
        // tweak 0.0.19 から：nativeID が nexcord.glass: の View にネイティブのガラスを敷く（liquidGlass、Glass.m）
        @"features": @[@"results", @"trace", @"liquidGlass"],
        // ガラスの種類：liquid（iOS 26 の UIGlassEffect）・blur（それより前の iOS のぼかし）・none（敷けない）
        @"glass": NXStatusGet(@"glass") ?: @"none",
    };
    NSData *json = [NSJSONSerialization dataWithJSONObject:info options:0 error:nil];
    NSString *js = [NSString stringWithFormat:@"globalThis.__NEXCORD_NATIVE__=%@;\n", [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding]];
    return [js dataUsingEncoding:NSUTF8StringEncoding];
}

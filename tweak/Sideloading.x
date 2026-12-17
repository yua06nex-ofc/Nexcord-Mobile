/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 自分で署名し直した Discord（バンドル ID とチームが変わる）でも動くようにする差し替え。
// App Store から入れた Discord（レシートがある）では何もしない。

#import <UIKit/UIKit.h>
#import <Security/Security.h>
#import <dlfcn.h>
#import "Sources/Nexcord.h"

static NSString *gAppPath;

/** 呼び出し元がアプリ本体（Discord の実行ファイルや同梱フレームワーク）か */
static BOOL CalledFromApp(const void *returnAddress) {
    Dl_info info;
    if (!returnAddress || !dladdr(returnAddress, &info) || !info.dli_fname) return NO;
    NSString *image = [NSString stringWithUTF8String:info.dli_fname];
    // Nexcord 自身からの呼び出しは本当の値を見る
    if ([image.lastPathComponent hasPrefix:@"NexcordTweak"]) return NO;
    return [image hasPrefix:gAppPath];
}

/** このアプリが実際に使えるキーチェーンのアクセスグループ（チーム ID 付き） */
static NSString *KeychainAccessGroup(void) {
    static NSString *group;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        NSDictionary *query = @{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrAccount: @"nexcord.accessGroupProbe",
            (__bridge id)kSecAttrService: @"nexcord",
            (__bridge id)kSecReturnAttributes: @YES,
        };
        CFDictionaryRef result = NULL;
        OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, (CFTypeRef *)&result);
        if (status == errSecItemNotFound) {
            NSMutableDictionary *add = [query mutableCopy];
            add[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;
            status = SecItemAdd((__bridge CFDictionaryRef)add, (CFTypeRef *)&result);
        }
        if (status == errSecSuccess && result) {
            group = [(__bridge NSDictionary *)result objectForKey:(__bridge id)kSecAttrAccessGroup];
        }
        if (result) CFRelease(result);
        if (!group) NXLog(@"キーチェーンのアクセスグループを取得できませんでした（%d）", (int)status);
    });
    return group;
}

@interface UIPasteboard (Private)
- (NSString *)_accessGroup;
@end

%group Sideloaded

%hook NSBundle

- (NSString *)bundleIdentifier {
    if (self == [NSBundle mainBundle] && CalledFromApp(__builtin_return_address(0))) return NX_DISCORD_BUNDLE_ID;
    return %orig;
}

- (id)objectForInfoDictionaryKey:(NSString *)key {
    if (self == [NSBundle mainBundle] && [key isEqualToString:@"CFBundleIdentifier"] && CalledFromApp(__builtin_return_address(0))) return NX_DISCORD_BUNDLE_ID;
    return %orig;
}

- (NSDictionary *)infoDictionary {
    NSDictionary *info = %orig;
    if (self != [NSBundle mainBundle] || !CalledFromApp(__builtin_return_address(0))) return info;
    NSMutableDictionary *spoofed = [info mutableCopy];
    spoofed[@"CFBundleIdentifier"] = NX_DISCORD_BUNDLE_ID;
    return spoofed;
}

%end

%hook NSFileManager

// 署名し直すと Discord の App Group が使えなくなるため、アプリ内のフォルダで代わりをする
- (NSURL *)containerURLForSecurityApplicationGroupIdentifier:(NSString *)groupIdentifier {
    NSURL *url = %orig;
    if (url) return url;
    NSURL *documents = [self URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
    NSURL *fallback = [[documents URLByAppendingPathComponent:@"AppGroup" isDirectory:YES] URLByAppendingPathComponent:groupIdentifier ?: @"default" isDirectory:YES];
    [self createDirectoryAtURL:fallback withIntermediateDirectories:YES attributes:nil error:nil];
    return fallback;
}

%end

%hook UIPasteboard

// ペーストボードは Discord 元のアクセスグループを使おうとして失敗するため、実際に使えるものを返す
- (NSString *)_accessGroup {
    return KeychainAccessGroup() ?: %orig;
}

%end

%end

%ctor {
    gAppPath = [NSBundle mainBundle].bundlePath;
    BOOL fromAppStore = [[NSFileManager defaultManager] fileExistsAtPath:[NSBundle mainBundle].appStoreReceiptURL.path];
    if (fromAppStore) return;
    NXLog(@"署名し直した Discord として動かします");
    %init(Sideloaded);
}

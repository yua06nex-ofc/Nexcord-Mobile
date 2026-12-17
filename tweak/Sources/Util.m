/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

#import "Nexcord.h"

void NXLog(NSString *format, ...) {
    va_list args;
    va_start(args, format);
    NSString *message = [[NSString alloc] initWithFormat:format arguments:args];
    va_end(args);
    NSLog(@"[Nexcord] %@", message);
}

NSURL *NXDirectory(void) {
    NSURL *documents = [[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
    NSURL *directory = [documents URLByAppendingPathComponent:@"Nexcord" isDirectory:YES];
    [[NSFileManager defaultManager] createDirectoryAtURL:directory withIntermediateDirectories:YES attributes:nil error:nil];
    return directory;
}

NSBundle *NXResourceBundle(void) {
    static NSBundle *bundle;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        NSArray<NSString *> *candidates = @[
            // IPA に組み込んだ場合
            [[NSBundle mainBundle].bundlePath stringByAppendingPathComponent:@"NexcordResources.bundle"],
            [[NSBundle mainBundle].bundlePath stringByAppendingPathComponent:@"Frameworks/NexcordResources.bundle"],
            // rootless 脱獄環境
            @"/var/jb/Library/Application Support/NexcordResources.bundle",
            @"/Library/Application Support/NexcordResources.bundle",
        ];
        for (NSString *path in candidates) {
            if ([[NSFileManager defaultManager] fileExistsAtPath:path]) {
                bundle = [NSBundle bundleWithPath:path];
                break;
            }
        }
        if (!bundle) NXLog(@"NexcordResources.bundle が見つかりません");
    });
    return bundle;
}

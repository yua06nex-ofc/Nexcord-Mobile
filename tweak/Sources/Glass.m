/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 本物の Liquid Glass（iOS 26 の UIGlassEffect）を、Nexcord の JS の View の後ろに敷く。
// Discord の JS からは UIGlassEffect を使える部品がないため、目印の nativeID を付けた View を見つけて、
// その中にネイティブのガラスを入れる。
//
//   nativeID の形：nexcord.glass:<regular|clear>:<角の丸み>[:<色 rrggbbaa>][:i]
//     i を付けると、押したときにガラスが光って弾む（interactive）。
//
// Fabric の View（RCTViewComponentView）は、props の nativeID が変わると setNativeId: を呼ぶので、そこで付け外しする。
// 使い回すとき（prepareForRecycle）は外す。目印の View には子を入れない約束（JS の LiquidGlass）なので、
// ここで足したガラスが Fabric の子の並びを崩すことはない。iOS 26 より前は、従来のぼかし（UIBlurEffect）にする。

#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/message.h>
#import <objc/runtime.h>
#import "Nexcord.h"

static NSString *const kGlassPrefix = @"nexcord.glass:";
static char kGlassViewKey;
static NSInteger gGlassCount;

typedef void (*SetNativeIdIMP)(id, SEL, NSString *);
typedef void (*RecycleIMP)(id, SEL);
static SetNativeIdIMP gSetNativeId;
static RecycleIMP gPrepareForRecycle;

BOOL NXNativeGlassAvailable(void) {
    return NSClassFromString(@"UIGlassEffect") != nil;
}

static UIColor *ColorFromHex(NSString *hex) {
    if (hex.length != 8) return nil;
    unsigned int value = 0;
    if (![[NSScanner scannerWithString:hex] scanHexInt:&value]) return nil;
    return [UIColor colorWithRed:((value >> 24) & 0xff) / 255.0 green:((value >> 16) & 0xff) / 255.0
                            blue:((value >> 8) & 0xff) / 255.0 alpha:(value & 0xff) / 255.0];
}

/** 目印から、ガラスの効果を作る（作れなければ nil） */
static UIVisualEffect *MakeEffect(NSArray<NSString *> *parts) {
    NSString *style = parts.count > 1 ? parts[1] : @"regular";
    NSString *tint = nil;
    BOOL interactive = NO;
    for (NSUInteger i = 3; i < parts.count; i++) {
        if ([parts[i] isEqualToString:@"i"]) interactive = YES;
        else if (parts[i].length == 8) tint = parts[i];
    }

    Class glass = NSClassFromString(@"UIGlassEffect");
    if (glass && [glass respondsToSelector:@selector(effectWithStyle:)]) {
        // UIGlassEffectStyleRegular = 0、UIGlassEffectStyleClear = 1
        NSInteger glassStyle = [style isEqualToString:@"clear"] ? 1 : 0;
        UIVisualEffect *effect = ((id (*)(Class, SEL, NSInteger))objc_msgSend)(glass, @selector(effectWithStyle:), glassStyle);
        if (!effect) return nil;
        if (interactive && [effect respondsToSelector:@selector(setInteractive:)]) {
            ((void (*)(id, SEL, BOOL))objc_msgSend)(effect, @selector(setInteractive:), YES);
        }
        UIColor *color = ColorFromHex(tint);
        if (color && [effect respondsToSelector:@selector(setTintColor:)]) {
            ((void (*)(id, SEL, UIColor *))objc_msgSend)(effect, @selector(setTintColor:), color);
        }
        return effect;
    }
    // iOS 26 より前：薄いぼかし
    return [UIBlurEffect effectWithStyle:[style isEqualToString:@"clear"] ? UIBlurEffectStyleSystemUltraThinMaterial : UIBlurEffectStyleSystemThinMaterial];
}

static void RemoveGlass(UIView *view) {
    UIVisualEffectView *glass = objc_getAssociatedObject(view, &kGlassViewKey);
    if (!glass) return;
    [glass removeFromSuperview];
    objc_setAssociatedObject(view, &kGlassViewKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
}

static void ApplyGlass(UIView *view, NSString *nativeId) {
    if (![nativeId isKindOfClass:[NSString class]] || ![nativeId hasPrefix:kGlassPrefix]) {
        RemoveGlass(view);
        return;
    }
    NSArray<NSString *> *parts = [[nativeId substringFromIndex:kGlassPrefix.length - 1] componentsSeparatedByString:@":"];
    // parts[0] は空（"nexcord.glass" の後ろの ":" から割るため）。parts[1] が種類、parts[2] が丸み
    UIVisualEffect *effect = MakeEffect(parts);
    if (!effect) {
        RemoveGlass(view);
        return;
    }
    CGFloat radius = parts.count > 2 ? MAX(0, MIN(200, parts[2].doubleValue)) : 0;

    UIVisualEffectView *glass = objc_getAssociatedObject(view, &kGlassViewKey);
    if (!glass) {
        glass = [[UIVisualEffectView alloc] initWithEffect:nil];
        glass.userInteractionEnabled = NO;
        glass.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        glass.frame = view.bounds;
        [view insertSubview:glass atIndex:0];
        objc_setAssociatedObject(view, &kGlassViewKey, glass, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        gGlassCount++;
    }
    glass.effect = effect;
    glass.layer.cornerRadius = radius;
    glass.layer.cornerCurve = kCACornerCurveContinuous;
    glass.clipsToBounds = radius > 0;
}

void NXGlassBegin(void) {
    Class cls = NSClassFromString(@"RCTViewComponentView");
    Method setMethod = cls ? class_getInstanceMethod(cls, @selector(setNativeId:)) : NULL;
    if (!setMethod) {
        NXStatusSet(@"glass", @"none");
        NXLog(@"RCTViewComponentView の setNativeId: が見つからないため、Liquid Glass を使えません");
        return;
    }
    gSetNativeId = (SetNativeIdIMP)method_getImplementation(setMethod);
    method_setImplementation(setMethod, imp_implementationWithBlock(^(UIView *view, NSString *nativeId) {
        gSetNativeId(view, @selector(setNativeId:), nativeId);
        @try {
            ApplyGlass(view, nativeId);
        } @catch (NSException *error) {
            NXLog(@"Liquid Glass を付けられませんでした：%@", error);
        }
    }));

    Method recycleMethod = class_getInstanceMethod(cls, @selector(prepareForRecycle));
    if (recycleMethod) {
        gPrepareForRecycle = (RecycleIMP)method_getImplementation(recycleMethod);
        method_setImplementation(recycleMethod, imp_implementationWithBlock(^(UIView *view) {
            RemoveGlass(view);
            gPrepareForRecycle(view, @selector(prepareForRecycle));
        }));
    }
    NXStatusSet(@"glass", NXNativeGlassAvailable() ? @"liquid" : @"blur");
}

NSInteger NXGlassCount(void) {
    return gGlassCount;
}

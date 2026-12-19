/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Liquid Glass のガラス。
// NexcordTweak 0.0.19 からは、本物の Liquid Glass（iOS 26 の UIGlassEffect）を使う。Discord の JS からは使える部品がない
// （v0.0.43 で Discord 357.1 の本体を調べた。Discord のぼかしの部品 DCDVisualEffectView は UIBlurEffectStyle の名前しか受け付けない）ので、
// 目印の nativeID（nexcord.glass:…）を付けた子のない View を置き、tweak（Glass.m）がその中にネイティブのガラスを敷く。
// iOS 26 より前の iPhone では、tweak は iOS のぼかしを敷くので、その上に下の見た目の要素を重ねる。
//
// tweak が古いとき（0.0.18 まで）は、Liquid Glass 風に描く。Discord の中にある iOS のぼかし（BackgroundBlurFill）の上に：
// - ほとんど透明な、テーマの色をほんの少し含んだ地（すき通る）
// - 上から下へ弱くなるつや（光が上から当たる）
// - 上の縁が明るく、下の縁が暗めの細い縁（光る縁。角では iOS が色をなめらかにつなぐ）
// - 下の縁の内側の、うっすらとした照り返し
// ぼかしは画面の後ろが動くたびに描き直されて電池を使うので、使うのは入力欄の 1 枚だけにする（小さな札には blur を渡さない）。

import { isObject } from "../lib/describe";
import { isProxyLike, nameOf, onModuleInitialized } from "../metro";
import { tracked } from "../metro/hook";
import { tweakHas } from "../native/commands";
import { mix, rgba } from "../theme/colors";
import { glassState } from "../theme/glassState";
import { GradientFill } from "./icons";
import { getBoundary } from "./overlay";
import { getReactNative, h } from "./react";

const BLUR_FILL_PATH = /BackgroundBlurFill\.native\.tsx$/;
const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };

let BlurFill: unknown;
let watching: (() => void) | undefined;

function takeBlur(exports: any) {
    if (BlurFill || exports == null || isProxyLike(exports)) return;
    try {
        glassState.blurShape = Object.keys(exports).slice(0, 8).map(k => `${k}:${nameOf(exports[k]) ?? typeof exports[k]}`).join(",");
        const fill = exports.BackgroundBlurFill;
        if (typeof fill === "function" || (isObject(fill) && "$$typeof" in fill)) {
            BlurFill = fill;
            glassState.blur = "見つけた";
        } else {
            glassState.blur = "形が違う";
        }
    } catch {
        glassState.blur = "形が違う";
    }
}

/** ぼかしの部品のファイルを探す（もう読み込まれていればすぐ、まだなら読み込まれたとき） */
export function installGlassBlur() {
    if (watching) return;
    for (const mod of tracked.values()) {
        const m = mod as any;
        if (m.isInitialized && typeof m.filePath === "string" && BLUR_FILL_PATH.test(m.filePath)) takeBlur(m.publicModule?.exports);
    }
    watching = onModuleInitialized(mod => {
        const m = mod as any;
        if (typeof m.filePath === "string" && BLUR_FILL_PATH.test(m.filePath)) {
            takeBlur(m.publicModule?.exports);
            watching?.();
        }
    });
}

/** ガラスの色（地・つや・縁）。accent はテーマのアクセント色。regular は地を少し濃く（文字の多いところ）、clear はすき通らせる */
export function liquidGlassColors(accent: string, variant: "regular" | "clear" = "regular") {
    const clear = variant === "clear";
    // 地はアクセントを白に大きく寄せた色（色ガラスにはせず、テーマの色味をほんの少しだけ含ませる）
    const body = mix(accent, "white", 0.82);
    return {
        body: rgba(body, clear ? 0.05 : 0.09),
        sheen: [rgba("#ffffff", clear ? 0.14 : 0.2), rgba("#ffffff", 0.04), rgba("#ffffff", 0), rgba("#ffffff", clear ? 0.03 : 0.05)],
        rimTop: rgba("#ffffff", clear ? 0.38 : 0.46),
        rimSide: rgba("#ffffff", clear ? 0.14 : 0.18),
        rimBottom: rgba(body, clear ? 0.08 : 0.12),
        glow: rgba(body, clear ? 0.16 : 0.22)
    };
}

/** tweak が敷くガラスの種類。liquid：iOS 26 の本物・blur：それより前の iOS のぼかし・undefined：tweak が敷けない */
export function nativeGlassKind(): "liquid" | "blur" | undefined {
    if (!tweakHas("liquidGlass")) return undefined;
    const glass = (globalThis as { __NEXCORD_NATIVE__?: { glass?: unknown; }; }).__NEXCORD_NATIVE__?.glass;
    return glass === "liquid" || glass === "blur" ? glass : undefined;
}

/** tweak（Glass.m）に渡す目印。色は #rrggbbaa（なければ色を付けない）、interactive は押したときに光って弾む */
export function glassNativeId(variant: "regular" | "clear", radius: number, options: { tint?: string; interactive?: boolean; } = {}) {
    const tint = options.tint && /^#[0-9a-f]{8}$/i.test(options.tint) ? `:${options.tint.slice(1).toLowerCase()}` : "";
    return `nexcord.glass:${variant}:${Math.max(0, Math.round(radius * 10) / 10)}${tint}${options.interactive ? ":i" : ""}`;
}

export interface LiquidGlassProps {
    radius: number;
    accent: string;
    variant?: "regular" | "clear";
    /** 後ろを iOS のぼかしでぼかす（Liquid Glass 風のとき。本物のガラスはいつもぼかす） */
    blur?: boolean;
    /** false にすると、つやを描かない（小さな札で軽くする） */
    sheen?: boolean;
    /** 本物のガラスにほんのり色を付ける（#rrggbbaa） */
    tint?: string;
    /** 本物のガラスを、押したときに光って弾むようにする */
    interactive?: boolean;
}

/**
 * Liquid Glass のガラスの層。親の箱いっぱいに広がる（中身は親の中で、この後ろに来るように置く）。
 * tweak 0.0.19 からは本物のガラス（iOS 26 より前は iOS のぼかし）、それより前は Liquid Glass 風に描く
 */
export function LiquidGlass(props: LiquidGlassProps) {
    const { View } = getReactNative();
    const kind = nativeGlassKind();
    const radius = props.radius;
    if (kind) {
        glassState.native++;
        // 子のない View にする約束（tweak がこの中にガラスを入れるので、Fabric の子の並びとぶつからない）。
        // collapsable を false にして、React Native に View を省かれないようにする
        const glass = h(View, {
            nativeID: glassNativeId(props.variant ?? "regular", radius, { tint: props.tint, interactive: props.interactive }),
            collapsable: false,
            pointerEvents: "none",
            style: { ...FILL, borderRadius: radius }
        });
        if (kind === "liquid") return glass;
        // iOS 26 より前：ぼかしの上に、つやと光る縁を重ねる
        return (
            <View pointerEvents="none" style={{ ...FILL, borderRadius: radius, overflow: "hidden" }}>
                {glass}
                {liquidGlassLayers(props, radius)}
            </View>
        );
    }
    return (
        <View pointerEvents="none" style={{ ...FILL, borderRadius: radius, overflow: "hidden" }}>
            {props.blur && BlurFill ? h(getBoundary(), null, h(BlurFill, { style: FILL })) : null}
            {liquidGlassLayers(props, radius)}
        </View>
    );
}

/** Liquid Glass 風の見た目の要素（地・つや・照り返し・光る縁） */
function liquidGlassLayers(props: LiquidGlassProps, radius: number) {
    const { View } = getReactNative();
    const c = liquidGlassColors(props.accent, props.variant);
    return [
        <View key="body" style={{ ...FILL, backgroundColor: c.body }} />,
        props.sheen === false ? null : h(GradientFill, { key: "sheen", colors: c.sheen, angle: 180, radius }),
        <View key="glow" style={{ position: "absolute", left: radius * 0.8, right: radius * 0.8, bottom: 1, height: 1, backgroundColor: c.glow }} />,
        <View key="rim" style={{
            ...FILL,
            borderRadius: radius,
            borderWidth: 1,
            borderTopColor: c.rimTop,
            borderLeftColor: c.rimSide,
            borderRightColor: c.rimSide,
            borderBottomColor: c.rimBottom
        }} />
    ];
}

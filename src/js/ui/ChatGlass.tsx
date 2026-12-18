/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 入力欄の後ろに敷くすりガラス（チャットの見た目が「ガラス」のとき）。
// Discord の中にある iOS のぼかしの部品（BackgroundBlurFill）で後ろをぼかし、その上に白っぽい薄い膜と細い縁を重ねる。
// 入力欄の箱（Mirei のバーを入れている箱）の、いちばん後ろ（zIndex -1）に置く。
// ぼかしの部品が見つからないときは、膜と縁だけを描く。箱が高すぎる（入力欄より広い）ときは描かない。

import { onSettingsChange } from "../api/settings";
import { isObject } from "../lib/describe";
import { isProxyLike, nameOf, onModuleInitialized } from "../metro";
import { tracked } from "../metro/hook";
import { solidPalette, themeSettings } from "../theme";
import { mix, rgba } from "../theme/colors";
import { glassState } from "../theme/glassState";
import { getBoundary } from "./overlay";
import { getReact, getReactNative, h } from "./react";

const BLUR_FILL_PATH = /BackgroundBlurFill\.native\.tsx$/;
/** これより高い箱は入力欄ではない（画面の大きな部分）とみなして描かない */
export const MAX_GLASS_HEIGHT = 240;
const RADIUS = 24;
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
export function installChatGlass() {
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

/** 箱の高さで描くかを決める（高すぎる箱は入力欄ではない） */
export function glassFits(height: number) {
    return height > 0 && height <= MAX_GLASS_HEIGHT;
}

export function ChatGlass() {
    const React = getReact();
    const { View } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onSettingsChange(rerender), []);
    const [height, setHeight] = React.useState(0);
    const theme = themeSettings();
    const palette = solidPalette();
    if (!palette || theme.preset === "discord" || theme.chatStyle !== "glass") {
        glassState.skipped = "テーマが Discord のまま、またはチャットの見た目がガラスではない";
        return null;
    }
    glassState.renders++;
    const frost = mix(palette.accent, "white", 0.8);
    const show = glassFits(height);
    const onLayout = (event: any) => {
        const layout = event?.nativeEvent?.layout;
        const next = Math.round(layout?.height ?? 0);
        glassState.size = `${Math.round(layout?.width ?? 0)}×${next}`;
        glassState.skipped = glassFits(next) ? "" : `箱が高すぎる（${next}）`;
        if (next !== height) setHeight(next);
    };
    return (
        <View pointerEvents="none" onLayout={onLayout} style={{ position: "absolute", top: 4, left: 8, right: 8, bottom: 4, zIndex: -1, borderRadius: RADIUS, overflow: "hidden", opacity: show ? 1 : 0 }}>
            {BlurFill ? h(getBoundary(), null, h(BlurFill, { style: FILL })) : null}
            <View style={{ ...FILL, backgroundColor: rgba(frost, 0.07) }} />
            <View style={{ ...FILL, borderRadius: RADIUS, borderWidth: 1, borderColor: rgba(frost, 0.18) }} />
        </View>
    );
}

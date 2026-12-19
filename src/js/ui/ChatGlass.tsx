/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 入力欄の後ろに敷くガラス（チャットの見た目が「Liquid Glass」のとき）。
// v0.0.43 から Liquid Glass 風（ui/LiquidGlass.tsx）：Discord の中にある iOS のぼかしの部品（BackgroundBlurFill）で後ろをぼかし、
// すき通った地・上からのつや・上が明るい光る縁を重ねる。
// 入力欄の箱（Mirei のバーを入れている箱）の、いちばん後ろ（zIndex -1）に置く。
// ぼかしの部品が見つからないときは、ぼかし以外を描く。箱が高すぎる（入力欄より広い）ときは描かない。

import { onSettingsChange } from "../api/settings";
import { solidPalette, themeSettings } from "../theme";
import { glassState } from "../theme/glassState";
import { installGlassBlur, LiquidGlass } from "./LiquidGlass";
import { getReact, getReactNative, h } from "./react";

/** これより高い箱は入力欄ではない（画面の大きな部分）とみなして描かない */
export const MAX_GLASS_HEIGHT = 240;
const RADIUS = 26;

/** ぼかしの部品のファイルを探す（もう読み込まれていればすぐ、まだなら読み込まれたとき） */
export function installChatGlass() {
    installGlassBlur();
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
        glassState.skipped = "テーマが Discord のまま、またはチャットの見た目が Liquid Glass ではない";
        return null;
    }
    glassState.renders++;
    const show = glassFits(height);
    const onLayout = (event: any) => {
        const layout = event?.nativeEvent?.layout;
        const next = Math.round(layout?.height ?? 0);
        glassState.size = `${Math.round(layout?.width ?? 0)}×${next}`;
        glassState.skipped = glassFits(next) ? "" : `箱が高すぎる（${next}）`;
        if (next !== height) setHeight(next);
    };
    return (
        <View pointerEvents="none" onLayout={onLayout} style={{ position: "absolute", top: 4, left: 8, right: 8, bottom: 4, zIndex: -1, opacity: show ? 1 : 0 }}>
            <LiquidGlass radius={RADIUS} accent={palette.accent} blur={show} />
        </View>
    );
}

void h;

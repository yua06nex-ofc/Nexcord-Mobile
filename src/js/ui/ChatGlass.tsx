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
// v0.0.50 までは入力欄の内側に一回り小さいガラスを置いたため、Discord の入力欄の枠と二重の枠になり、
// 透けた後ろでメッセージが入力欄の途中でぱっと消えるのが見えた（実機）。v0.0.51 から、入力欄と Mirei のバーを
// まとめる 1 枚の板（横いっぱい・上の角だけ丸い・ほとんど透けない）にする。下は画面の下まで伸ばす（切り取られたらそこまで）。

import { onSettingsChange } from "../api/settings";
import { solidPalette, themeSettings } from "../theme";
import { glassState } from "../theme/glassState";
import { installGlassBlur, LiquidGlass } from "./LiquidGlass";
import { withAlpha } from "./panelColors";
import { getReact, getReactNative, h } from "./react";

/** これより高い箱は入力欄ではない（画面の大きな部分）とみなして描かない（下に伸ばした分を含む） */
export const MAX_GLASS_HEIGHT = 300;
const RADIUS = 24;
/** 画面の下（ホームバーの分）へ伸ばす量 */
const EXTEND_BOTTOM = 48;
/** 板の地の濃さ（後ろのメッセージが読めない濃さ） */
export const DOCK_ALPHA = 0.9;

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
    if (!palette || theme.preset === "discord") {
        glassState.skipped = "テーマが Discord のまま";
        return null;
    }
    const glassy = theme.chatStyle === "glass";
    glassState.renders++;
    const show = glassFits(height);
    const onLayout = (event: any) => {
        const layout = event?.nativeEvent?.layout;
        const next = Math.round(layout?.height ?? 0);
        glassState.size = `${Math.round(layout?.width ?? 0)}×${next}`;
        glassState.skipped = glassFits(next) ? "" : `箱が高すぎる（${next}）`;
        if (next !== height) setHeight(next);
    };
    const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderTopLeftRadius: RADIUS, borderTopRightRadius: RADIUS };
    return (
        <View pointerEvents="none" onLayout={onLayout} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: -EXTEND_BOTTOM, zIndex: -1, opacity: show ? 1 : 0 }}>
            <View style={{ ...fill, overflow: "hidden" }}>
                {glassy ? <LiquidGlass radius={RADIUS} accent={palette.accent} blur={show} /> : null}
                <View style={{ ...fill, backgroundColor: withAlpha(palette.bg1 ?? "#1e1f22", DOCK_ALPHA) }} />
            </View>
            {/* 光る縁：上がいちばん明るく、横はうすく */}
            <View style={{ ...fill, borderTopWidth: 1, borderLeftWidth: 1, borderRightWidth: 1, borderColor: withAlpha("#ffffff", 0.1) }} />
            <View style={{ position: "absolute", top: 0, left: RADIUS, right: RADIUS, height: 1, backgroundColor: withAlpha("#ffffff", 0.28) }} />
        </View>
    );
}

/** 画面の下の帯の高さの上限（ホームバーの分より大きい隙間は、入力欄が画面の下にないとみなす） */
export const MAX_FOOT = 60;

/** 下の帯を描く高さ。描かないときは 0 */
export function footHeight(gap: number, mountedInputs: number) {
    if (mountedInputs <= 0 || !(gap > 0) || gap > MAX_FOOT) return 0;
    return gap;
}

/**
 * チャット画面のいちばん下（ホームバーの分）の帯。入力欄の板と同じ色で、板とつながって見える。
 * 入力欄の箱は画面の下の手前で切り取られるので、板を下へ伸ばしても届かない（v0.0.51 の実機でバーの下に写真の隙間が出た）。
 * そこで、チャット画面の枠（theme/gradient.ts の setScreenFoot）の写真のすぐ上に敷く。中身より下なので、何も隠さない
 */
export function ChatFoot(props: { gap: number; mounted: number; }) {
    const { View } = getReactNative();
    const theme = themeSettings();
    const palette = solidPalette();
    const height = footHeight(props.gap, props.mounted);
    if (!View || !palette || theme.preset === "discord" || !height) return null;
    return <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height, backgroundColor: withAlpha(palette.bg1 ?? "#1e1f22", DOCK_ALPHA) }} />;
}

void h;

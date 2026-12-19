/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 nexcordTheme/image.css の移植。
 */

// テーマの背景の写真を描く。
// - ThemeBackground：Discord の画面全体の後ろに敷く（サーバーの列など、地が透けているところで見える）。
// - PhotoFill：Discord のグラデーションの部品（ThemedGradient）の代わりに描く（theme/gradient.ts が差し替える）。
//   チャットの画面などは中に不透明な層があり、全体の後ろの写真はそこで隠れるため（v0.0.36 の実機で地が黒くなった）。
//   部品の位置を測って写真をずらし、どの画面でも画面の左上にそろえる（一覧と画面の境で写真がずれないように）。
// 写真を暗くするのは黒い幕、ぼかしは React Native の Image の blurRadius で行う。
// 写真の上にグラデーションを重ねるとき（Windows 版の gradientOverlay）は、写真のすぐ上（黒い幕の下）に薄く重ねる。
// v0.0.42 までは幕の上に重ねていたので、淡い色のグラデーション（Sakura など）では写真全体が白っぽくなり、文字が読みにくかった。
// いちばん上には、テーマの地の色の膜（パネルの濃さ）を重ねる。Discord はグラデーション中、一覧やチャットの地を透かすので、
// Windows 版の image.css のようにパネルの地を半透明にする代わりに、写真そのものにテーマの色をかぶせて、文字を読みやすくする。

import { onSettingsChange } from "../api/settings";
import { solidPalette, themeSettings, type ThemeSettings } from "../theme";
import { mix, rgba } from "../theme/colors";
import { imageActive, overlayActive } from "../theme/extras";
import { gradientColorsFor, setPhotoStandIn } from "../theme/gradient";
import { imageUri } from "../native/media";
import { GradientFill } from "./icons";
import { getReact, getReactNative, h } from "./react";

const RESIZE: Record<string, string> = { cover: "cover", contain: "contain", tile: "repeat", center: "center" };
const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };

/** 写真の下の地の色（写真を読み込むまでと、写真の外側） */
function backdropColor() {
    return mix(solidPalette()?.bg2 ?? "#1a1a1e", "black", 0.4);
}

/** パネルの濃さが 100% のときの、テーマの地の色の膜の濃さ */
export const PANEL_VEIL_MAX = 0.45;

/** 写真のいちばん上にかぶせる、テーマの地の色の膜（パネルの濃さ 0〜100% で、透明〜PANEL_VEIL_MAX） */
export function panelVeil(panelOpacity: number, base: string | undefined) {
    const layer = Math.min(1, Math.max(0, (Number.isFinite(panelOpacity) ? panelOpacity : 0) / 100));
    return rgba(base ?? "#000000", Math.round(PANEL_VEIL_MAX * layer * 1000) / 1000);
}

/** 写真と、その上の幕と、重ねるグラデーション（animated を渡すと、写真をその中に入れる） */
export function PhotoLayers(props: { theme: ThemeSettings; uri: string; wrapImage?: (image: unknown) => unknown; }) {
    const { View, Image } = getReactNative();
    const { theme } = props;
    if (!Image) return null;
    const image = h(Image, {
        source: { uri: props.uri },
        resizeMode: RESIZE[theme.imageFit] ?? "cover",
        blurRadius: theme.blur > 0 ? theme.blur : undefined,
        style: { width: "100%", height: "100%" }
    });
    return (
        <View pointerEvents="none" style={{ ...FILL, backgroundColor: backdropColor() }}>
            {props.wrapImage ? props.wrapImage(image) : image}
            {overlayActive(theme) ? (
                <View style={{ ...FILL, opacity: Math.min(0.8, theme.gradientOverlay / 100) }}>
                    <GradientFill colors={gradientColorsFor(theme)} angle={theme.gradientAngle} />
                </View>
            ) : null}
            <View style={{ ...FILL, backgroundColor: `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, theme.dim / 100))})` }} />
            <View style={{ ...FILL, backgroundColor: panelVeil(theme.panelOpacity, solidPalette()?.bg0) }} />
        </View>
    );
}

export function ThemeBackground() {
    const React = getReact();
    const { View, Animated } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onSettingsChange(rerender), []);
    const theme = themeSettings();
    const fade = React.useRef(Animated ? new Animated.Value(0) : null).current;
    const uri = imageActive(theme) ? imageUri(theme.activeImage) : "";
    // 写真が替わったら、ふわっと出す
    React.useEffect(() => {
        if (!fade || !uri) return;
        fade.setValue(0);
        Animated.timing(fade, { toValue: 1, duration: 600, useNativeDriver: true }).start();
    }, [uri]);
    if (!uri) return null;
    return (
        <View pointerEvents="none" style={FILL}>
            <PhotoLayers theme={theme} uri={uri} wrapImage={fade ? image => h(Animated.View, { style: { ...FILL, opacity: fade } }, image) : undefined} />
        </View>
    );
}

/** 位置がこれより外なら、画面の外（画面が横から入ってくる途中など）なので使わない */
export function usableOffset(x: number, y: number, width: number, height: number) {
    return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < width && Math.abs(y) < height;
}

/**
 * 写真の置き方。写真は画面の大きさ（箱のほうが大きければ箱の大きさ）で、画面の左上にそろえる。
 * ただし、箱のどこにもすき間ができないよう、ずらす量は「箱を覆いきれる範囲」に収める。
 * v0.0.38 の実機では、画面が横から滑って入ってくる途中で測った位置のまま写真がずれ、チャンネル一覧の
 * 右側やチャットの欄が写真のない黒になった。箱が画面の端に接していれば、この収め方で位置も正しくなる。
 */
export function photoPlacement(offset: [number, number], box: [number, number], win: { width: number; height: number; }) {
    const width = Math.max(win.width, box[0]);
    const height = Math.max(win.height, box[1]);
    // -0 は 0 にそろえる
    const clamp = (value: number, min: number) => Math.min(0, Math.max(min, value)) || 0;
    const known = box[0] > 0 && box[1] > 0;
    return {
        left: known ? clamp(-offset[0], box[0] - width) : -offset[0] || 0,
        top: known ? clamp(-offset[1], box[1] - height) : -offset[1] || 0,
        width,
        height
    };
}

/** 測り直す時刻（ミリ秒）。画面が滑って入ってくるあいだは位置が変わるので、落ち着くまで何回か測る */
const REMEASURE_MS = [300, 800, 1600, 3200];

/**
 * Discord のグラデーションの部品の代わりに描く写真。部品の箱いっぱいに広がり、写真は画面の大きさで、
 * 画面の左上にそろえる（部品が画面の途中から始まっていても、写真の位置は画面全体で同じになる）。
 */
export function PhotoFill() {
    const React = getReact();
    const { View, Dimensions } = getReactNative();
    const ref = React.useRef<any>(null);
    const [offset, setOffset] = React.useState<[number, number]>([0, 0]);
    const [box, setBox] = React.useState<[number, number]>([0, 0]);
    const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);
    React.useEffect(() => () => { for (const t of timers.current) clearTimeout(t); }, []);
    const theme = themeSettings();
    const size = Dimensions?.get?.("window") ?? { width: 390, height: 844 };
    const measure = () => {
        const node = ref.current;
        if (!node || typeof node.measureInWindow !== "function") return;
        try {
            node.measureInWindow((x: number, y: number) => {
                if (!usableOffset(x, y, size.width, size.height)) return;
                setOffset((prev: [number, number]) => prev[0] === x && prev[1] === y ? prev : [x, y]);
            });
        } catch { }
    };
    const onLayout = (event: any) => {
        const layout = event?.nativeEvent?.layout;
        if (layout && Number.isFinite(layout.width) && Number.isFinite(layout.height)) {
            const next: [number, number] = [layout.width, layout.height];
            setBox((prev: [number, number]) => prev[0] === next[0] && prev[1] === next[1] ? prev : next);
        }
        measure();
        for (const t of timers.current) clearTimeout(t);
        timers.current = REMEASURE_MS.map(ms => setTimeout(measure, ms));
    };
    if (!imageActive(theme)) return null;
    const place = photoPlacement(offset, box, size);
    return (
        <View ref={ref} onLayout={onLayout} pointerEvents="none" style={{ ...FILL, overflow: "hidden" }}>
            <View style={{ position: "absolute", ...place }}>
                <PhotoLayers theme={theme} uri={imageUri(theme.activeImage)} />
            </View>
        </View>
    );
}

/** グラデーションの部品の代わりに PhotoFill を描くよう、theme/gradient.ts に登録する */
export function installPhotoStandIn() {
    setPhotoStandIn(PhotoFill);
}

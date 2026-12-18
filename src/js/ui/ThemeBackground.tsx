/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 nexcordTheme/image.css の移植。
 */

// Discord の画面の後ろに、テーマの背景の画像を敷く。Discord の背景の色はテーマが透かすので、画像が見える。
// 画像を暗くするのは黒い幕、ぼかしは React Native の Image の blurRadius で行う。
// 写真の上にグラデーションを重ねるとき（Windows 版の gradientOverlay）は、幕の上にグラデーションを薄く重ねる。

import { onSettingsChange } from "../api/settings";
import { solidPalette, themeSettings } from "../theme";
import { mix } from "../theme/colors";
import { imageActive, overlayActive } from "../theme/extras";
import { gradientColorsFor } from "../theme/gradient";
import { imageUri } from "../native/media";
import { GradientFill } from "./icons";
import { getReact, getReactNative, h } from "./react";

const RESIZE: Record<string, string> = { cover: "cover", contain: "contain", tile: "repeat", center: "center" };

export function ThemeBackground() {
    const React = getReact();
    const { View, Image, Animated } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onSettingsChange(rerender), []);
    const theme = themeSettings();
    const fade = React.useRef(Animated ? new Animated.Value(0) : null).current;
    const uri = imageActive(theme) ? imageUri(theme.activeImage) : "";
    // 画像が替わったら、ふわっと出す
    React.useEffect(() => {
        if (!fade || !uri) return;
        fade.setValue(0);
        Animated.timing(fade, { toValue: 1, duration: 600, useNativeDriver: true }).start();
    }, [uri]);
    if (!uri || !Image) return null;

    const palette = solidPalette();
    const backdrop = mix(palette?.bg2 ?? "#1a1a1e", "black", 0.4);
    const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };
    const image = h(Image, {
        source: { uri },
        resizeMode: RESIZE[theme.imageFit] ?? "cover",
        blurRadius: theme.blur > 0 ? theme.blur : undefined,
        style: { width: "100%", height: "100%" }
    });
    return (
        <View pointerEvents="none" style={{ ...fill, backgroundColor: backdrop }}>
            {fade ? h(Animated.View, { style: { ...fill, opacity: fade } }, image) : image}
            <View style={{ ...fill, backgroundColor: `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, theme.dim / 100))})` }} />
            {overlayActive(theme) ? (
                <View style={{ ...fill, opacity: Math.min(0.8, theme.gradientOverlay / 100) }}>
                    <GradientFill colors={gradientColorsFor(theme)} angle={theme.gradientAngle} />
                </View>
            ) : null}
        </View>
    );
}

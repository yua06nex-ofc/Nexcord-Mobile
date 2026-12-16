/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/nexcord/customize/Preview.tsx（Nexcord, GPL-3.0-or-later）の移植。
 */

// カスタマイズの画面のいちばん上に出す、チャットの見本。選んだ色・背景・フォントをその場で見せる
// （Discord 全体には、再読み込みしたときに反映される）。

import { imageUri } from "../native/media";
import type { ThemeSettings } from "../theme";
import { mix, rgba } from "../theme/colors";
import { gradientColorsFor } from "../theme/gradient";
import { APP_ICONS, currentAppIcon, iconPreviewUri } from "../native/appIcon";
import { backgroundMode, gradientBands, themeColors, themeName } from "./customizeModel";
import { tones } from "./panelColors";
import { getReactNative, h } from "./react";

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };
const TEXT = "#f2f3f5";
const MUTED = "rgba(242, 243, 245, 0.62)";

function Backdrop(props: { theme: ThemeSettings; base: string; }) {
    const { View, Image } = getReactNative();
    const { theme } = props;
    const mode = backgroundMode(theme);
    if (mode === "photo" && Image) {
        return (
            <View style={{ ...FILL, backgroundColor: mix(props.base, "black", 0.4) }}>
                {h(Image, { source: { uri: imageUri(theme.activeImage) }, resizeMode: "cover", blurRadius: theme.blur > 0 ? theme.blur / 2 : undefined, style: { width: "100%", height: "100%" } })}
                <View style={{ ...FILL, backgroundColor: `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, theme.dim / 100))})` }} />
            </View>
        );
    }
    if (mode === "gradient") {
        const { direction, bands } = gradientBands(gradientColorsFor(theme), theme.gradientAngle);
        return h(View, { style: { ...FILL, flexDirection: direction } }, ...bands.map((color, i) => h(View, { key: i, style: { flex: 1, backgroundColor: color } })));
    }
    return <View style={{ ...FILL, backgroundColor: props.base }} />;
}

function Message(props: { name: string; text: string; color: string; panel: string; font?: string; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "flex-start", marginTop: 8 }}>
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: props.color, marginRight: 8 }} />
            <View style={{ flexShrink: 1, backgroundColor: props.panel, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6 }}>
                <Text style={{ color: props.color, fontSize: 12, fontWeight: "700", fontFamily: props.font }}>{props.name}</Text>
                <Text style={{ color: TEXT, fontSize: 13, lineHeight: 18, fontFamily: props.font }}>{props.text}</Text>
            </View>
        </View>
    );
}

/** チャットの見本。icon が true ならアプリのアイコンも並べる */
export function CustomizePreview(props: { theme: ThemeSettings; icon?: boolean; }) {
    const { View, Text, Image } = getReactNative();
    const { theme } = props;
    const { base, accent } = themeColors(theme);
    const mode = backgroundMode(theme);
    const panelAlpha = mode === "photo" ? Math.max(0.35, theme.panelOpacity / 100) : mode === "gradient" ? 0.5 : 0.92;
    const panel = rgba(mix(base, "white", 0.07), panelAlpha);
    const font = theme.font || undefined;
    const iconId = currentAppIcon();
    const appIcon = APP_ICONS.find(i => i.id === iconId);
    const summary = [themeName(theme.preset), mode === "photo" ? "写真" : mode === "gradient" ? "グラデーション" : "単色", theme.font ? "フォント" : ""].filter(Boolean).join(" / ");

    return (
        <View style={{ marginBottom: 14 }}>
            <View style={{ height: 210, borderRadius: 22, overflow: "hidden", borderWidth: 0.5, borderColor: tones().separator }}>
                <Backdrop theme={theme} base={base} />
                <View style={{ flex: 1, padding: 12 }}>
                    <View style={{ flexDirection: "row", alignItems: "center" }}>
                        <View style={{ backgroundColor: panel, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}>
                            <Text style={{ color: TEXT, fontSize: 13, fontWeight: "700", fontFamily: font }}># ざつだん</Text>
                        </View>
                        <View style={{ flex: 1 }} />
                        {props.icon && Image && appIcon ? h(Image, { source: { uri: iconPreviewUri(appIcon.id) }, style: { width: 30, height: 30, borderRadius: 8 } }) : null}
                    </View>
                    <Message name="ゆづき" text="夜に聴くプレイリスト、つくったよ。" color={accent} panel={panel} font={font} />
                    <Message name="みれい" text="ありがとう。あとで聴いてみるね。" color={mix(accent, "white", 0.35)} panel={panel} font={font} />
                    <View style={{ flex: 1 }} />
                    <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: panel, borderRadius: 999, paddingLeft: 14, paddingRight: 4, height: 34 }}>
                        <Text numberOfLines={1} style={{ flex: 1, color: MUTED, fontSize: 13, fontFamily: font }}>#ざつだん へメッセージを送信</Text>
                        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: accent, alignItems: "center", justifyContent: "center" }}>
                            <Text style={{ color: "#ffffff", fontSize: 14, fontWeight: "700", lineHeight: 16 }}>↑</Text>
                        </View>
                    </View>
                </View>
            </View>
            <Text style={{ color: tones().faint, fontSize: 12, marginTop: 7, marginHorizontal: 16 }}>{`プレビュー：${summary}`}</Text>
        </View>
    );
}

void h;

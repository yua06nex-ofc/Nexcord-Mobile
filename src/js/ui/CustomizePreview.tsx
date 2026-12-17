/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/nexcord/customize/Preview.tsx（Nexcord, GPL-3.0-or-later）の移植。
 * 形は Nexcord-Settings-Kit のプレビューに合わせてある。
 */

// カスタマイズの画面の上の見本。チャットの頭・メッセージ・添付・下のタブを、選んでいる下書きの色・背景・フォントで描く
// （Discord 全体には、保存して再読み込みしたときに反映される）。アイコンのタブでは、ホーム画面のアイコンを大きく出す。

import type { ThemeSettings } from "../theme";
import { mix } from "../theme/colors";
import { gradientColorsFor } from "../theme/gradient";
import { APP_ICONS, iconPreviewUri } from "../native/appIcon";
import { imageUri } from "../native/media";
import { backgroundMode, MODE_LABELS, themeColors, themeName } from "./customizeModel";
import { GradientFill, Icon, type IconName } from "./icons";
import { COLORS } from "./panelColors";
import { getReactNative, h } from "./react";

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };
const BAR = "rgba(10, 10, 14, 0.32)";

function Backdrop(props: { theme: ThemeSettings; base: string; }) {
    const { View, Image } = getReactNative();
    const { theme } = props;
    const mode = backgroundMode(theme);
    if (mode === "photo" && Image) {
        return (
            <View style={{ ...FILL, backgroundColor: mix(props.base, "black", 0.4) }}>
                {h(Image, { source: { uri: imageUri(theme.activeImage) }, resizeMode: theme.imageFit === "contain" ? "contain" : "cover", blurRadius: theme.blur > 0 ? theme.blur / 2 : undefined, style: { width: "100%", height: "100%" } })}
                <View style={{ ...FILL, backgroundColor: `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, theme.dim / 100))})` }} />
            </View>
        );
    }
    if (mode === "gradient") return <GradientFill colors={gradientColorsFor(theme)} angle={theme.gradientAngle} />;
    return <View style={{ ...FILL, backgroundColor: props.base }} />;
}

function Avatar(props: { letter: string; color: string; ink: string; round?: boolean; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ width: 28, height: 28, borderRadius: props.round ? 14 : 8, backgroundColor: props.color, alignItems: "center", justifyContent: "center", marginRight: 9 }}>
            <Text style={{ color: props.ink, fontSize: 11, fontWeight: "800" }}>{props.letter}</Text>
        </View>
    );
}

function Message(props: { name: string; time: string; text: string; avatar: unknown; font?: string; spacing: number; children?: unknown; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: 10 }}>
            {props.avatar}
            <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text style={{ color: "#ffffff", fontSize: 12, fontWeight: "700", fontFamily: props.font }}>{props.name}</Text>
                    <Text style={{ color: "rgba(240, 234, 238, 0.7)", fontSize: 9, fontFamily: "Menlo", marginLeft: 7 }}>{props.time}</Text>
                </View>
                <Text style={{ color: "#f8f4f4", fontSize: 14, lineHeight: 21, marginTop: 1, fontFamily: props.font, letterSpacing: props.spacing ? props.spacing / 100 * 14 : undefined }}>{props.text}</Text>
                {props.children}
            </View>
        </View>
    );
}

/** 「Night Walk」の添付（音楽のプレイリストのような札） */
function Attachment(props: { accent: string; font?: string; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 5, height: 40, maxWidth: 236, borderRadius: 7, borderWidth: 1, borderColor: "rgba(255, 255, 255, 0.15)", backgroundColor: "rgba(12, 12, 14, 0.37)", overflow: "hidden" }}>
            <View style={{ width: 46, height: 40, overflow: "hidden" }}>
                <GradientFill colors={[mix(props.accent, "white", 0.55), props.accent]} angle={160} />
                <View style={{ position: "absolute", left: 15, top: 12, width: 16, height: 16, borderRadius: 8, backgroundColor: "rgba(20, 16, 20, 0.55)" }} />
            </View>
            <View style={{ paddingHorizontal: 10 }}>
                <Text style={{ color: "#ffffff", fontSize: 11, fontWeight: "700", fontFamily: props.font }}>Night Walk</Text>
                <Text style={{ color: "rgba(240, 234, 238, 0.66)", fontSize: 8, fontFamily: "Menlo", letterSpacing: 0.6, marginTop: 1 }}>PLAYLIST · 8 TRACKS</Text>
            </View>
        </View>
    );
}

const APP_TABS: { icon: IconName; label: string; }[] = [
    { icon: "home", label: "ホーム" }, { icon: "chat", label: "チャット" }, { icon: "activity", label: "通知" }, { icon: "profile", label: "プロフィール" }
];

function AppBar(props: { accent: string; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ flexDirection: "row", backgroundColor: BAR, borderTopWidth: 1, borderTopColor: "rgba(255, 255, 255, 0.11)" }}>
            {APP_TABS.map(tab => {
                const active = tab.label === "チャット";
                const color = active ? props.accent : "#d2ccd0";
                return h(View, { key: tab.label, style: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 46 } },
                    <Icon name={tab.icon} size={19} color={color} active={active} />,
                    <Text style={{ color, fontSize: 9, marginTop: 2, fontWeight: active ? "700" : "500" }}>{tab.label}</Text>);
            })}
        </View>
    );
}

/** 見出しの右の「● LIVE」 */
function LiveFlag() {
    const { View, Text } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#b2c9b4", marginRight: 6 }} />
            <Text style={{ color: COLORS.muted, fontSize: 10, fontWeight: "700", fontFamily: "Menlo", letterSpacing: 1.2 }}>LIVE</Text>
        </View>
    );
}

/** チャットの見本 */
function ChatStage(props: { theme: ThemeSettings; }) {
    const { View, Text } = getReactNative();
    const { theme } = props;
    const { base, accent } = themeColors(theme);
    const font = theme.font || undefined;
    return (
        <View style={{ borderRadius: 12, overflow: "hidden", borderWidth: 1, borderColor: "rgba(255, 255, 255, 0.16)", backgroundColor: base }}>
            <Backdrop theme={theme} base={base} />
            <View style={{ flexDirection: "row", alignItems: "center", height: 36, paddingHorizontal: 13, backgroundColor: BAR, borderBottomWidth: 1, borderBottomColor: "rgba(255, 255, 255, 0.09)" }}>
                <Text style={{ color: accent, fontSize: 15, fontWeight: "700", marginRight: 6 }}>#</Text>
                <Text style={{ color: "#f8f4f4", fontSize: 13, fontWeight: "700", fontFamily: font }}>ラウンジ</Text>
            </View>
            <View style={{ paddingHorizontal: 12, paddingTop: 11, paddingBottom: 2 }}>
                <Message name="ゆづき" time="20:14" text="夜に聴くプレイリスト、つくったよ。" font={font} spacing={theme.fontSpacing} avatar={<Avatar letter="Y" color="#ebc8be" ink="#262027" />}>
                    <Attachment accent={accent} font={font} />
                </Message>
                <Message name="そら" time="20:15" text="ありがとう。あとで聴いてみるね。" font={font} spacing={theme.fontSpacing} avatar={<Avatar letter="S" color="#c7d5ca" ink="#253a37" round />} />
            </View>
            <AppBar accent={accent} />
        </View>
    );
}

/** ホーム画面のアイコンの見本 */
function IconStage(props: { icon: string; }) {
    const { View, Text, Image } = getReactNative();
    const icon = APP_ICONS.find(i => i.id === props.icon) ?? APP_ICONS[0];
    return (
        <View style={{ minHeight: 168, alignItems: "center", justifyContent: "center", backgroundColor: mix(COLORS.base, "black", 0.15), borderWidth: 1, borderColor: COLORS.border, borderRadius: 12 }}>
            {Image ? h(Image, { source: { uri: iconPreviewUri(icon.id) }, style: { width: 82, height: 82, borderRadius: 18 } }) : <View style={{ width: 82, height: 82, borderRadius: 18, backgroundColor: icon.accent }} />}
            <Text style={{ color: COLORS.text, fontSize: 12, fontWeight: "600", marginTop: 8 }}>Nexcord</Text>
            <Text style={{ color: COLORS.muted, fontSize: 11, marginTop: 2 }}>{icon.label}</Text>
        </View>
    );
}

/** プレビューの板（見出し・見本・下の要約）。icon を渡すと、アイコンの見本にする */
export function CustomizePreview(props: { theme: ThemeSettings; icon?: string; }) {
    const { View, Text } = getReactNative();
    const { theme } = props;
    const mode = backgroundMode(theme);
    return (
        <View style={{ backgroundColor: COLORS.card, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, padding: 11, marginBottom: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10, paddingHorizontal: 2 }}>
                <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: "700", letterSpacing: -0.5 }}>プレビュー</Text>
                <LiveFlag />
            </View>
            {props.icon ? <IconStage icon={props.icon} /> : <ChatStage theme={theme} />}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 9, paddingHorizontal: 2 }}>
                <Text style={{ color: COLORS.muted, fontSize: 12 }}>{props.icon ? "アプリのアイコン" : "テーマ / 背景"}</Text>
                <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 12, fontWeight: "600", flexShrink: 1, marginLeft: 8 }}>
                    {props.icon ? APP_ICONS.find(i => i.id === props.icon)?.label ?? "" : `${themeName(theme.preset)} / ${MODE_LABELS[mode]}`}
                </Text>
            </View>
        </View>
    );
}

void h;

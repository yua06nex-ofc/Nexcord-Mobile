/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/nexcord/customize/Preview.tsx（Nexcord, GPL-3.0-or-later）の移植。
 * 形は Nexcord-Settings-Kit のプレビューに合わせてある。
 */

// カスタマイズの画面の上の見本。チャットの頭・メッセージ・添付・メンションの行・リアクション・入力欄を、
// 選んでいる下書きの色・背景・フォント・チャットの見た目で描く
// （Discord 全体には、保存して再読み込みしたときに反映される）。アイコンのタブでは、ホーム画面のアイコンを大きく出す。
// 写真の重ね方（グラデーション・黒い幕・テーマの色の膜の順）は、ui/ThemeBackground の PhotoLayers と同じ。

import type { ThemeSettings } from "../theme";
import { mix } from "../theme/colors";
import { overlayActive } from "../theme/extras";
import { gradientColorsFor } from "../theme/gradient";
import { APP_ICONS, iconPreviewUri } from "../native/appIcon";
import { imageUri } from "../native/media";
import { backgroundMode, type ChatLook, chatLook, MODE_LABELS, themeColors, themeName, usesPhoto } from "./customizeModel";
import { GradientFill, Icon } from "./icons";
import { panelVeil } from "./ThemeBackground";
import { COLORS } from "./panelColors";
import { getReactNative, h } from "./react";

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };
const BAR = "rgba(10, 10, 14, 0.32)";

function Backdrop(props: { theme: ThemeSettings; base: string; }) {
    const { View, Image } = getReactNative();
    const { theme } = props;
    const mode = backgroundMode(theme);
    if (usesPhoto(mode) && Image) {
        return (
            <View style={{ ...FILL, backgroundColor: mix(props.base, "black", 0.4) }}>
                {h(Image, { source: { uri: imageUri(theme.activeImage) }, resizeMode: theme.imageFit === "contain" ? "contain" : "cover", blurRadius: theme.blur > 0 ? theme.blur / 2 : undefined, style: { width: "100%", height: "100%" } })}
                {overlayActive(theme) ? (
                    <View style={{ ...FILL, opacity: Math.min(0.8, theme.gradientOverlay / 100) }}>
                        <GradientFill colors={gradientColorsFor(theme)} angle={theme.gradientAngle} />
                    </View>
                ) : null}
                <View style={{ ...FILL, backgroundColor: `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, theme.dim / 100))})` }} />
                <View style={{ ...FILL, backgroundColor: panelVeil(theme.panelOpacity, props.base) }} />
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

function Message(props: { name: string; time: string; text: unknown; avatar: unknown; font?: string; spacing: number; children?: unknown; }) {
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

/** メンションされた行（左の線と、うっすらとした地） */
function MentionBand(props: { look: ChatLook; children?: unknown; }) {
    const { View } = getReactNative();
    return (
        <View style={{ marginHorizontal: -12, paddingLeft: 10, paddingRight: 12, paddingTop: 6, marginBottom: 6, backgroundColor: props.look.mention, borderLeftWidth: 2, borderLeftColor: props.look.gutter }}>
            {props.children}
        </View>
    );
}

/** リアクションの札（押したものはアクセントの枠） */
function Reaction(props: { look: ChatLook; emoji: string; count: number; mine?: boolean; }) {
    const { View, Text } = getReactNative();
    const { look } = props;
    return (
        <View style={{ flexDirection: "row", alignItems: "center", height: 22, paddingHorizontal: 7, marginRight: 5, borderRadius: 7, borderWidth: 1, borderColor: props.mine ? look.reactedBorder : look.reactionBorder, backgroundColor: props.mine ? look.reacted : look.reaction }}>
            <Text style={{ fontSize: 11 }}>{props.emoji}</Text>
            <Text style={{ color: props.mine ? look.reactedText : "rgba(240, 234, 238, 0.8)", fontSize: 10, fontWeight: "700", marginLeft: 4 }}>{props.count}</Text>
        </View>
    );
}

/** 入力欄（半透明の地と、入力中に光る枠） */
function InputBar(props: { look: ChatLook; font?: string; }) {
    const { View, Text } = getReactNative();
    const { look } = props;
    return (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingTop: 6, paddingBottom: 10 }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: look.reaction, marginRight: 7 }}>
                <Icon name="plus" size={15} color="#f1edf1" />
            </View>
            <View style={{ flex: 1, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: look.inputBorderActive, backgroundColor: look.input, flexDirection: "row", alignItems: "center", paddingLeft: 13, paddingRight: 4 }}>
                <Text numberOfLines={1} style={{ flex: 1, color: "rgba(240, 234, 238, 0.55)", fontSize: 12, fontFamily: props.font }}>#ラウンジ へメッセージ</Text>
                <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: look.send }}>
                    <Text style={{ color: "#ffffff", fontSize: 14, fontWeight: "800", marginTop: -1 }}>↑</Text>
                </View>
            </View>
        </View>
    );
}

/** チャットの見た目の札の小さな見本（メンションの行・リアクション・入力欄） */
export function ChatSample(props: { theme: ThemeSettings; }) {
    const { View } = getReactNative();
    const { base } = themeColors(props.theme);
    const look = chatLook(props.theme);
    const line = (width: string, opacity: number) => <View style={{ width, height: 3, borderRadius: 2, backgroundColor: "#f1edf1", opacity, marginBottom: 3 }} />;
    return (
        <View style={{ width: 104, height: 70, borderRadius: 8, overflow: "hidden", backgroundColor: base, paddingTop: 7 }}>
            <View style={{ paddingLeft: 7, paddingRight: 8, paddingVertical: 5, backgroundColor: look.mention, borderLeftWidth: 2, borderLeftColor: look.gutter }}>
                <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 3 }}>
                    <View style={{ width: 20, height: 7, borderRadius: 3, backgroundColor: look.mentionPill, marginRight: 4 }} />
                    {line("40%", 0.55)}
                </View>
                <View style={{ flexDirection: "row" }}>
                    <View style={{ width: 16, height: 8, borderRadius: 3, borderWidth: 1, borderColor: look.reactedBorder, backgroundColor: look.reacted, marginRight: 3 }} />
                    <View style={{ width: 13, height: 8, borderRadius: 3, borderWidth: 1, borderColor: look.reactionBorder, backgroundColor: look.reaction }} />
                </View>
            </View>
            <View style={{ position: "absolute", left: 6, right: 6, bottom: 6, height: 15, borderRadius: 8, borderWidth: 1, borderColor: look.inputBorderActive, backgroundColor: look.input, alignItems: "flex-end", justifyContent: "center", paddingRight: 2 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: look.send }} />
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
    const look = chatLook(theme);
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
                <MentionBand look={look}>
                    <Message name="そら" time="20:15" font={font} spacing={theme.fontSpacing} avatar={<Avatar letter="S" color="#c7d5ca" ink="#253a37" round />}
                        text={[<Text key="m" style={{ color: look.mentionText, backgroundColor: look.mentionPill, fontWeight: "700" }}> @あなた </Text>, " 今夜いっしょに聴こう"]}>
                        <View style={{ flexDirection: "row", marginTop: 5 }}>
                            <Reaction look={look} emoji="🌙" count={3} mine />
                            <Reaction look={look} emoji="✨" count={1} />
                        </View>
                    </Message>
                </MentionBand>
            </View>
            <InputBar look={look} font={font} />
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

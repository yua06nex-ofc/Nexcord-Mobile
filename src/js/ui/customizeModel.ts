/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/nexcord/customize/data.ts（Nexcord, GPL-3.0-or-later）の移植。
 */

// カスタマイズの画面で使う、画面に依存しない計算（いまの色・背景の種類・プレビューのグラデーション）。

import { blend, chatColors, type ChatStyle, type GradientPresetName, isHexColor, PRESETS, type PresetName } from "../theme/colors";
import { imageActive, OVERLAY_RANGE, overlayActive } from "../theme/extras";

export type CustomizeTab = "theme" | "background" | "type" | "icon";
export const CUSTOMIZE_TABS: readonly CustomizeTab[] = ["theme", "background", "type", "icon"];
export const TAB_LABELS: Record<CustomizeTab, string> = { theme: "テーマ", background: "背景", type: "フォント", icon: "アイコン" };

export type BackgroundMode = "solid" | "gradient" | "photo" | "mix";
export const BACKGROUND_MODES: readonly BackgroundMode[] = ["solid", "gradient", "photo", "mix"];
export const MODE_LABELS: Record<BackgroundMode, string> = { solid: "単色", gradient: "グラデーション", photo: "写真", mix: "写真＋グラデーション" };
/** 背景の種類の札に出す短い名前 */
export const MODE_SHORT: Record<BackgroundMode, string> = { solid: "単色", gradient: "グラデ", photo: "写真", mix: "写真＋グラデ" };

/** チャットの見た目の名前と説明 */
export const CHAT_STYLE_LABELS: Record<ChatStyle, { label: string; note: string; }> = {
    glass: { label: "Liquid Glass", note: "すき通った入力欄と光る縁、やわらかいアクセント" },
    vivid: { label: "くっきり", note: "アクセントを濃くして、メンションを目立たせる" },
    discord: { label: "Discord のまま", note: "チャットの色は Discord の標準" }
};

/** Discord 標準の色（Windows 版の DISCORD_BASE と DISCORD_ACCENT） */
export const DISCORD_COLORS = { base: "#313338", accent: "#5865f2" };

interface ColorChoice { preset: string; customBase: string; customAccent: string; }

/** いまのテーマの地の色とアクセントの色 */
export function themeColors(theme: ColorChoice) {
    if (theme.preset === "discord") return DISCORD_COLORS;
    if (theme.preset === "custom") {
        return {
            base: isHexColor(theme.customBase) ? theme.customBase : PRESETS.nexcord.base,
            accent: isHexColor(theme.customAccent) ? theme.customAccent : PRESETS.nexcord.accent
        };
    }
    const preset = PRESETS[theme.preset as PresetName] ?? PRESETS.nexcord;
    return { base: preset.base, accent: preset.accent };
}

/** 見本に使うチャットの色（メンションの行・左の線・@ の札・入力欄・リアクション） */
export interface ChatLook {
    mention: string; gutter: string; mentionPill: string; mentionText: string;
    input: string; inputBorder: string; inputBorderActive: string;
    reaction: string; reactionBorder: string; reacted: string; reactedBorder: string; reactedText: string;
    send: string;
}

/** Discord の標準のチャットの色（見本用） */
const DISCORD_CHAT: ChatLook = {
    mention: "rgba(240, 178, 50, 0.1)", gutter: "#f0b232", mentionPill: "rgba(88, 101, 242, 0.3)", mentionText: "#c9cdfb",
    input: "rgba(56, 58, 64, 0.92)", inputBorder: "rgba(255, 255, 255, 0.05)", inputBorderActive: "rgba(255, 255, 255, 0.12)",
    reaction: "rgba(255, 255, 255, 0.06)", reactionBorder: "rgba(255, 255, 255, 0)", reacted: "rgba(88, 101, 242, 0.3)", reactedBorder: "#5865f2", reactedText: "#dee0fc",
    send: "#5865f2"
};

/** いまのテーマとチャットの見た目での、チャットの色（見本用） */
export function chatLook(theme: ColorChoice & { chatStyle: ChatStyle; }): ChatLook {
    if (theme.preset === "discord" || theme.chatStyle === "discord") return DISCORD_CHAT;
    const { base, accent } = themeColors(theme);
    const c = chatColors(base, accent, theme.chatStyle);
    return {
        mention: c.mention, gutter: accent, mentionPill: c.mentionPill, mentionText: c.mentionText,
        input: c.chatInput, inputBorder: c.chatInputBorder, inputBorderActive: c.chatInputBorderActive,
        reaction: c.reaction, reactionBorder: c.reactionBorder, reacted: c.reacted, reactedBorder: c.reactedBorder, reactedText: c.reactedText,
        send: accent
    };
}

/** テーマの名前（Nexcord-Settings-Kit の言い方）。並びもキットと同じ */
export const THEME_LABELS: Record<PresetName, string> = {
    sakura: "さくら", midnight: "ミッドナイト", forest: "フォレスト", sunset: "サンセット", ocean: "オーシャン",
    lavender: "ラベンダー", nexcord: "Nexcord", mono: "モノクロ", aurora: "オーロラ"
};

/** グラデーションの名前（キットの言い方）。並びもキットと同じ */
export const GRADIENT_LABELS: Record<GradientPresetName, string> = {
    sakura: "さくら", twilight: "トワイライト", mint: "ミント", ocean: "オーシャン", peach: "ピーチ", aurora: "オーロラ",
    lavender: "ラベンダー", night: "ナイト", lemon: "レモン", berry: "ベリー", forest: "フォレスト", sunset: "サンセット",
    cotton: "コットンキャンディ", fire: "ファイア", neon: "ネオン", rainbow: "レインボー"
};

/** テーマの名前 */
export function themeName(preset: string) {
    if (preset === "discord") return "Discord 標準";
    if (preset === "custom") return "カスタム";
    return THEME_LABELS[preset as PresetName] ?? THEME_LABELS.nexcord;
}

/** 一覧をたたんでいるとき、最初の count 個と、選んでいるもの */
export function visibleKeys<T extends string>(keys: readonly T[], open: boolean, current: string, count = 6): T[] {
    if (open) return [...keys];
    const head = keys.slice(0, count);
    const picked = keys.find(key => key === current);
    return picked && !head.includes(picked) ? [...head, picked] : head;
}

/** いま実際に使っている背景の種類（写真は、テーマが Discord 標準でなく、写真を選んでいるときだけ） */
export function backgroundMode(theme: { preset: string; gradient: boolean; images: string[]; activeImage: string; gradientOverlay?: number; }): BackgroundMode {
    if (overlayActive({ ...theme, gradientOverlay: theme.gradientOverlay ?? 0 })) return "mix";
    if (imageActive(theme)) return "photo";
    return theme.gradient ? "gradient" : "solid";
}

/** 写真を使う種類か（写真を選ぶ欄を出す） */
export function usesPhoto(mode: BackgroundMode) {
    return mode === "photo" || mode === "mix";
}

/** 背景の種類を変えるときに書き換える設定 */
export function modePatch(mode: BackgroundMode, theme: { images: string[]; activeImage: string; gradientOverlay?: number; }) {
    if (mode === "gradient") return { gradient: true, activeImage: "" };
    if (mode === "photo" || mode === "mix") {
        const active = theme.images.includes(theme.activeImage) ? theme.activeImage : theme.images[0] ?? "";
        if (mode === "photo") return { gradient: false, activeImage: active };
        const overlay = theme.gradientOverlay ?? 0;
        return { gradient: true, activeImage: active, gradientOverlay: overlay >= OVERLAY_RANGE.min ? overlay : OVERLAY_RANGE.initial };
    }
    return { gradient: false, activeImage: "" };
}

/**
 * グラデーションを細い帯で描くための色と向き（react-native-svg がない版で使う）。
 * 角度は CSS と同じ（0 が上へ、90 が右へ、180 が下へ）。斜めは近いほうの縦か横にまとめる。
 */
export function gradientBands(colors: readonly string[], angle: number, count = 24) {
    const stops = colors.filter(isHexColor);
    const list = stops.length >= 2 ? stops : stops.length === 1 ? [stops[0], stops[0]] : ["#000000", "#000000"];
    const a = ((angle % 360) + 360) % 360;
    const horizontal = (a > 45 && a < 135) || (a > 225 && a < 315);
    const reversed = horizontal ? a > 180 : a < 90 || a > 270;
    const bands: string[] = [];
    for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : i / (count - 1);
        const pos = t * (list.length - 1);
        const index = Math.min(list.length - 2, Math.floor(pos));
        bands.push(blend(list[index], list[index + 1], pos - index));
    }
    if (reversed) bands.reverse();
    return { direction: horizontal ? "row" as const : "column" as const, bands };
}

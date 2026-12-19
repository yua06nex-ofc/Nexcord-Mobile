/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord テーマの色。Windows 版（src/equicordplugins/nexcordTheme/theme.ts）と同じ値と計算にそろえる。

export const PRESETS = {
    aurora: { label: "Nexcord Aurora", base: "#0d1330", accent: "#7c8cff", gradient: ["#38c8f0", "#a66bff"] },
    nexcord: { label: "Nexcord", base: "#0f1530", accent: "#6f86ff" },
    midnight: { label: "Midnight", base: "#0b0d14", accent: "#7a8cff" },
    lavender: { label: "Lavender", base: "#1d1730", accent: "#b18cff" },
    sakura: { label: "Sakura", base: "#2a1720", accent: "#ff8fb8" },
    sunset: { label: "Sunset", base: "#2a1612", accent: "#ff9a5a" },
    forest: { label: "Forest", base: "#102019", accent: "#4fd18b" },
    ocean: { label: "Ocean", base: "#0b1d2a", accent: "#36c5f0" },
    mono: { label: "Monochrome", base: "#141414", accent: "#d0d0d0" }
} as const;

export type PresetName = keyof typeof PRESETS;

export const GRADIENT_PRESETS = {
    aurora: ["#38c8f0", "#a66bff"],
    twilight: ["#38c8f0", "#7c8cff", "#e070ff"],
    sakura: ["#ffc2dd", "#ff8fb8", "#c38bff"],
    peach: ["#ffd3a5", "#ff9a8b"],
    cotton: ["#a1c4fd", "#fbc2eb"],
    lavender: ["#d6c8ff", "#8f7bff"],
    mint: ["#c2f5e0", "#43c6ac"],
    lemon: ["#fff6a8", "#ffb86b"],
    sunset: ["#ffb15a", "#ff5e8a", "#8a4dff"],
    ocean: ["#2ad1c9", "#2a8cff", "#3a3fd6"],
    neon: ["#00f5a0", "#00d9f5"],
    berry: ["#8e2de2", "#ff4b8b"],
    fire: ["#f12711", "#f5af19"],
    forest: ["#134e5e", "#71b280"],
    night: ["#0f2027", "#203a43", "#2c5364"],
    rainbow: ["#ff7a7a", "#ffd36b", "#5ee0ff"]
} as const;

export type GradientPresetName = keyof typeof GRADIENT_PRESETS;

export function isHexColor(value: unknown): value is string {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function toRgb(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
}

export function toHex([r, g, b]: number[]) {
    return "#" + [r, g, b].map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
}

export function mix(hex: string, target: "black" | "white", amount: number) {
    const to = target === "black" ? 0 : 255;
    return toHex(toRgb(hex).map(v => v + (to - v) * amount));
}

/** React Native が読める rgba() */
export function rgba(hex: string, alpha: number) {
    const [r, g, b] = toRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000})`;
}

/** 2 つの色の間の色（t = 0 で a、1 で b） */
export function blend(a: string, b: string, t: number) {
    const x = toRgb(a), y = toRgb(b);
    return toHex(x.map((v, i) => v + (y[i] - v) * t));
}

// ---- Discord が返した色を見て変える（対応表にない名前の色のため） ----

interface Parsed { rgb: [number, number, number]; alpha: number; }

/** #rrggbb・#rrggbbaa・rgb()・rgba() を読む */
export function parseColor(value: string): Parsed | undefined {
    const v = value.trim();
    let m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(v);
    if (m) return { rgb: toRgb("#" + m[1]), alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 };
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(v);
    if (m) return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], alpha: m[4] === undefined ? 1 : Number(m[4]) };
    return undefined;
}

/**
 * Discord に渡す色を 16 進（#rrggbb、半透明なら #rrggbbaa）にそろえる。
 * Discord の色に透明度を足す関数（ColorUtils の hexWithOpacity）は 16 進しか読めず、
 * rgba(…) を渡すと「Invalid hex color format」で落ちる（v0.0.33 の実機で、単色・写真のテーマのとき）。
 * React Native は #rrggbbaa も読める。読めない色はそのまま返す
 */
export function toDiscordColor(value: string): string {
    const parsed = parseColor(value);
    if (!parsed) return value;
    const hex = toHex(parsed.rgb);
    if (parsed.alpha >= 1) return hex;
    return hex + Math.round(Math.min(1, Math.max(0, parsed.alpha)) * 255).toString(16).padStart(2, "0");
}

function formatColor(rgb: number[], alpha: number) {
    if (alpha >= 1) return toHex(rgb);
    return rgba(toHex(rgb), alpha);
}

function toHsl([r, g, b]: number[]): [number, number, number] {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
}

function fromHsl([h, s, l]: number[]): number[] {
    const k = (n: number) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/**
 * 色のない暗い灰色（Discord の背景・シート・設定の行など）なら、明るさはそのままで base の色味を付ける。
 * 当てはまらなければ undefined
 */
export function tintNeutral(value: string, base: string): string | undefined {
    const c = parseColor(value);
    if (!c) return undefined;
    const [, s, l] = toHsl(c.rgb);
    if (s > 0.12 || l > 0.32 || l < 0.02) return undefined;
    const [bh, bs] = toHsl(toRgb(base));
    return formatColor(fromHsl([bh, Math.min(bs, 0.45), l]), c.alpha);
}

/** Discord の青紫（#5865f2 のなかま）なら、アクセント色の色味にする。当てはまらなければ undefined */
export function retintBrand(value: string, accent: string): string | undefined {
    const c = parseColor(value);
    if (!c) return undefined;
    const [h, s, l] = toHsl(c.rgb);
    if (h < 222 || h > 248 || s < 0.45 || l < 0.25 || l > 0.85) return undefined;
    const [ah, as, al] = toHsl(toRgb(accent));
    // #5865f2 の明るさ（0.65）を基準に、アクセント色の明るさへずらす
    const nl = Math.min(0.92, Math.max(0.12, l + (al - 0.65)));
    return formatColor(fromHsl([ah, as, nl]), c.alpha);
}

export interface Palette {
    bg0: string; bg1: string; bg2: string; bg3: string; bg4: string;
    float: string; input: string; hover: string;
    accent: string; accentHover: string; accentActive: string; accentText: string;
    // チャットの色（iOS 版だけ。空の文字は「Discord の色のまま」）
    mention: string; mentionHover: string; highlight: string; highlightHover: string;
    mentionPill: string; mentionText: string; spine: string;
    chatInput: string; chatInputActive: string; chatInputBorder: string; chatInputBorderActive: string;
    reaction: string; reactionBorder: string; reacted: string; reactedBorder: string; reactedText: string;
}

/**
 * チャットの見た目。glass（Liquid Glass）：すき通った入力欄と光る縁、やわらかいアクセント / くっきり：アクセントを濃く /
 * discord：チャットの色は Discord のまま（背景の色とアクセントだけテーマにする）
 */
export type ChatStyle = "glass" | "vivid" | "discord";
export const CHAT_STYLES: readonly ChatStyle[] = ["glass", "vivid", "discord"];

export function isChatStyle(value: unknown): value is ChatStyle {
    return typeof value === "string" && (CHAT_STYLES as readonly string[]).includes(value);
}

/** チャットの色の名前（Palette の中の） */
export type ChatKey = "mention" | "mentionHover" | "highlight" | "highlightHover" | "mentionPill" | "mentionText" | "spine"
    | "chatInput" | "chatInputActive" | "chatInputBorder" | "chatInputBorderActive"
    | "reaction" | "reactionBorder" | "reacted" | "reactedBorder" | "reactedText";
export const CHAT_KEYS: readonly ChatKey[] = [
    "mention", "mentionHover", "highlight", "highlightHover", "mentionPill", "mentionText", "spine",
    "chatInput", "chatInputActive", "chatInputBorder", "chatInputBorderActive",
    "reaction", "reactionBorder", "reacted", "reactedBorder", "reactedText"
];

/** チャットの色（メンションされた行・@ の札・スレッドの線・入力欄・リアクション）をテーマから作る */
export function chatColors(base: string, accent: string, style: ChatStyle = "glass"): Record<ChatKey, string> {
    if (style === "discord") return Object.fromEntries(CHAT_KEYS.map(key => [key, ""])) as Record<ChatKey, string>;
    const vivid = style === "vivid";
    const lift = (amount: number) => mix(base, "white", amount);
    // Liquid Glass：縁は白っぽい細い線。入力中の縁はアクセントで光らせる
    const frost = mix(accent, "white", 0.78);
    const glow = mix(accent, "white", 0.25);
    const shared = {
        mention: rgba(accent, vivid ? 0.22 : 0.13),
        mentionHover: rgba(accent, vivid ? 0.3 : 0.19),
        highlight: rgba(accent, vivid ? 0.16 : 0.09),
        highlightHover: rgba(accent, vivid ? 0.22 : 0.14),
        mentionPill: rgba(accent, vivid ? 0.38 : 0.24),
        mentionText: mix(accent, "white", vivid ? 0.62 : 0.5),
        spine: rgba(mix(accent, "white", 0.2), vivid ? 0.75 : 0.45),
        reactedText: mix(accent, "white", 0.55)
    };
    if (vivid) {
        return {
            ...shared,
            chatInput: rgba(lift(0.1), 0.86),
            chatInputActive: rgba(lift(0.13), 0.92),
            chatInputBorder: rgba(accent, 0.48),
            chatInputBorderActive: rgba(accent, 0.95),
            reaction: rgba(lift(0.1), 0.7),
            reactionBorder: rgba(lift(0.32), 0.32),
            reacted: rgba(accent, 0.34),
            reactedBorder: rgba(accent, 0.95)
        };
    }
    // Liquid Glass 風（v0.0.43 から）：入力欄の地はほとんど透明にして、後ろのガラス（ui/ChatGlass）のぼかしを見せる。
    // 縁は白に近い細い線、入力中はアクセントで光らせる
    const rim = mix(frost, "white", 0.5);
    return {
        ...shared,
        chatInput: rgba(frost, 0.12),
        chatInputActive: rgba(frost, 0.17),
        chatInputBorder: rgba(rim, 0.26),
        chatInputBorderActive: rgba(glow, 0.8),
        reaction: rgba(frost, 0.12),
        reactionBorder: rgba(rim, 0.24),
        reacted: rgba(accent, 0.26),
        reactedBorder: rgba(glow, 0.85)
    };
}

/** 背景色とアクセント色から、Discord の各部分の色を作る（Windows 版の render と同じ割合） */
export function makePalette(base: string, accent: string, chat: ChatStyle = "glass"): Palette {
    return {
        ...chatColors(base, accent, chat),
        bg0: mix(base, "black", 0.28),
        bg1: mix(base, "black", 0.14),
        bg2: base,
        bg3: mix(base, "white", 0.05),
        bg4: mix(base, "white", 0.09),
        float: mix(base, "white", 0.04),
        input: mix(base, "white", 0.07),
        hover: rgba(mix(base, "white", 0.12), 0.5),
        accent,
        accentHover: mix(accent, "black", 0.12),
        accentActive: mix(accent, "black", 0.24),
        accentText: mix(accent, "white", 0.25)
    };
}

/**
 * Discord の色の名前（デスクトップの CSS 変数を大文字にしたもの）と、パレットのどれを使うか。
 * Windows 版の surfaces.css・accent.css と同じ対応。iOS 版にない名前は単に使われない。
 */
export const TOKEN_MAP: Record<string, keyof Palette> = {
    BACKGROUND_BASE_LOWEST: "bg0",
    BACKGROUND_BASE_LOWER: "bg1",
    BACKGROUND_BASE_LOW: "bg2",
    BACKGROUND_SURFACE_HIGH: "bg3",
    BACKGROUND_SURFACE_HIGHER: "bg4",
    BACKGROUND_SURFACE_HIGHEST: "bg4",
    BACKGROUND_TERTIARY: "bg0",
    BACKGROUND_SECONDARY: "bg1",
    BACKGROUND_SECONDARY_ALT: "bg1",
    BACKGROUND_PRIMARY: "bg2",
    BACKGROUND_MOBILE_PRIMARY: "bg2",
    BACKGROUND_MOBILE_SECONDARY: "bg1",
    BACKGROUND_MOBILE_SECONDARY_ALT: "bg1",
    BG_BASE_TERTIARY: "bg0",
    BG_BASE_SECONDARY: "bg1",
    BG_BASE_PRIMARY: "bg2",
    BG_MOBILE_PRIMARY: "bg2",
    BG_MOBILE_SECONDARY: "bg1",
    BG_SURFACE_RAISED: "bg3",
    BG_SURFACE_OVERLAY: "float",
    BG_SURFACE_OVERLAY_TMP: "float",
    BACKGROUND_FLOATING: "float",
    BACKGROUND_NESTED_FLOATING: "float",
    MODAL_BACKGROUND: "float",
    MODAL_FOOTER_BACKGROUND: "bg3",
    HOME_BACKGROUND: "bg2",
    CHAT_BACKGROUND: "bg2",
    CHAT_BACKGROUND_DEFAULT: "bg2",
    APP_FRAME_BACKGROUND: "bg0",
    CARD_PRIMARY_BG: "bg3",
    CARD_SECONDARY_BG: "bg4",
    CARD_BACKGROUND_DEFAULT: "bg3",
    CHANNELTEXTAREA_BACKGROUND: "input",
    INPUT_BACKGROUND: "input",
    INPUT_BACKGROUND_DEFAULT: "input",
    BACKGROUND_MODIFIER_HOVER: "hover",
    BACKGROUND_MOD_SUBTLE: "hover",
    // iOS 版だけの名前（v0.0.12 の診断で見つかったもの）
    CHAT_INPUT_BACKGROUND: "input",
    CARD_SECONDARY_BACKGROUND_DEFAULT: "bg4",
    EMBED_BACKGROUND: "bg3",
    EMBED_BACKGROUND_ALTERNATE: "bg4",
    BACKGROUND_CODE: "bg1",

    BRAND_500: "accent",
    CONTROL_BRAND_FOREGROUND: "accent",
    CONTROL_BRAND_FOREGROUND_NEW: "accent",
    CHAT_INPUT_SEND_BUTTON_ACTIVE_BACKGROUND: "accent",
    CHECKBOX_BACKGROUND_SELECTED_DEFAULT: "accent",
    BRAND_560: "accentHover",
    BRAND_600: "accentActive",
    BRAND_EXPERIMENT: "accent",
    BRAND_EXPERIMENT_500: "accent",
    BRAND_EXPERIMENT_560: "accentHover",
    BRAND_EXPERIMENT_600: "accentActive",
    BACKGROUND_BRAND: "accent",
    BUTTON_FILLED_BRAND_BACKGROUND: "accent",
    BUTTON_FILLED_BRAND_BACKGROUND_HOVER: "accentHover",
    BUTTON_FILLED_BRAND_BACKGROUND_ACTIVE: "accentActive",
    REDESIGN_BUTTON_PRIMARY_BACKGROUND: "accent",
    REDESIGN_BUTTON_PRIMARY_HOVER_BACKGROUND: "accentHover",
    REDESIGN_BUTTON_PRIMARY_PRESSED_BACKGROUND: "accentActive",
    TEXT_BRAND: "accentText",
    TEXT_LINK: "accentText",

    // チャット（v0.0.36。Discord 357.1 の JS の束にある名前と、前の版の名前）
    MESSAGE_MENTIONED_BACKGROUND_DEFAULT: "mention",
    MESSAGE_MENTIONED_BACKGROUND_HOVER: "mentionHover",
    BACKGROUND_MENTIONED: "mention",
    BACKGROUND_MENTIONED_HOVER: "mentionHover",
    MESSAGE_HIGHLIGHT_BACKGROUND_DEFAULT: "highlight",
    MESSAGE_HIGHLIGHT_BACKGROUND_HOVER: "highlightHover",
    BACKGROUND_MESSAGE_HIGHLIGHT: "highlight",
    BACKGROUND_MESSAGE_HIGHLIGHT_HOVER: "highlightHover",
    MENTION_BACKGROUND: "mentionPill",
    MENTION_FOREGROUND: "mentionText",
    THREAD_CHANNEL_SPINE_DEFAULT: "spine",
    MOBILE_CHATINPUT_BACKGROUND_DEFAULT: "chatInput",
    MOBILE_CHATINPUT_BACKGROUND_ACTIVE: "chatInputActive",
    MOBILE_CHATINPUT_BORDER_DEFAULT: "chatInputBorder",
    MOBILE_CHATINPUT_BORDER_ACTIVE: "chatInputBorderActive",
    REDESIGN_CHAT_INPUT_BACKGROUND: "chatInput",
    REACTION_BACKGROUND_DEFAULT: "reaction",
    REACTION_BORDER_DEFAULT: "reactionBorder",
    REACTION_BACKGROUND_REACTED_DEFAULT: "reacted",
    REACTION_BORDER_REACTED_DEFAULT: "reactedBorder",
    REACTION_TEXT_REACTED_DEFAULT: "reactedText"
};

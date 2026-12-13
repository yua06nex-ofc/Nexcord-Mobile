/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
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

export interface Palette {
    bg0: string; bg1: string; bg2: string; bg3: string; bg4: string;
    float: string; input: string; hover: string;
    accent: string; accentHover: string; accentActive: string; accentText: string;
}

/** 背景色とアクセント色から、Discord の各部分の色を作る（Windows 版の render と同じ割合） */
export function makePalette(base: string, accent: string): Palette {
    return {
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
    TEXT_LINK: "accentText"
};

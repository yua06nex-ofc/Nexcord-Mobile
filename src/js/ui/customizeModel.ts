/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/nexcord/customize/data.ts（Nexcord, GPL-3.0-or-later）の移植。
 */

// カスタマイズの画面で使う、画面に依存しない計算（いまの色・背景の種類・プレビューのグラデーション）。

import { blend, isHexColor, PRESETS, type PresetName } from "../theme/colors";
import { imageActive } from "../theme/extras";

export type CustomizeTab = "theme" | "background" | "type" | "icon";
export const CUSTOMIZE_TABS: readonly CustomizeTab[] = ["theme", "background", "type", "icon"];
export const TAB_LABELS: Record<CustomizeTab, string> = { theme: "テーマ", background: "背景", type: "フォント", icon: "アイコン" };

export type BackgroundMode = "solid" | "gradient" | "photo";
export const MODE_LABELS: Record<BackgroundMode, string> = { solid: "単色", gradient: "グラデーション", photo: "写真" };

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

/** テーマの名前（Windows 版の themeName と同じ言い方） */
export function themeName(preset: string) {
    if (preset === "discord") return "Discord 標準";
    if (preset === "custom") return "カスタム";
    return PRESETS[preset as PresetName]?.label ?? PRESETS.nexcord.label;
}

/** いま実際に使っている背景の種類（写真は、テーマが Discord 標準でなく、写真を選んでいるときだけ） */
export function backgroundMode(theme: { preset: string; gradient: boolean; images: string[]; activeImage: string; }): BackgroundMode {
    if (imageActive(theme)) return "photo";
    return theme.gradient ? "gradient" : "solid";
}

/** 背景の種類を変えるときに書き換える設定 */
export function modePatch(mode: BackgroundMode, theme: { images: string[]; activeImage: string; }) {
    if (mode === "gradient") return { gradient: true, activeImage: "" };
    if (mode === "photo") {
        const active = theme.images.includes(theme.activeImage) ? theme.activeImage : theme.images[0] ?? "";
        return { gradient: false, activeImage: active };
    }
    return { gradient: false, activeImage: "" };
}

/**
 * プレビューの背景のグラデーションを、細い帯で描くための色と向き。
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

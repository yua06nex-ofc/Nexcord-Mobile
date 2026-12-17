/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 軽量モード（電池）の表示の文と決まり。テストしやすいように画面から分けた。

import type { PowerInfo } from "../../power";

/** 節電中に使う、画面の書き換えの上限（1 秒あたりの回数） */
export const FRAME_CAP = 60;
/** 裏に回ったときにメモリを返す間隔の下限。返すと戻ったときに画像を読み直すので、電池のため頻度を抑える */
export const TRIM_GAP_MS = 15 * 60_000;
/** 真っ黒の背景 */
export const OLED_BLACK = "#000000";

export function batteryLabel(info: PowerInfo) {
    return typeof info.level === "number" ? `${Math.round(info.level * 100)}%` : "－";
}

export function chargeLabel(info: PowerInfo) {
    switch (info.state) {
        case "charging": return "充電中";
        case "full": return "満充電";
        case "unplugged": return "電池で動作";
        default: return "分からない";
    }
}

export function thermalLabel(info: PowerInfo) {
    switch (info.thermal) {
        case "nominal": return "ふつう";
        case "fair": return "少し温かい";
        case "serious": return "熱い";
        case "critical": return "とても熱い";
        default: return "－";
    }
}

/** 画面の書き換えの上限の様子を、1 行で */
export function frameCapLine(o: { supported: boolean; enabled: boolean; screenMax?: number; cap?: number; }) {
    if (!o.enabled) return "オフ（iPhone の最大まで書き換える）";
    if (!o.supported) return "新しい IPA（NexcordTweak 0.0.16 以上）で使えます";
    if (typeof o.screenMax === "number" && o.screenMax > 0 && o.screenMax <= FRAME_CAP) return `この iPhone はもともと 1 秒 ${o.screenMax} 回までなので、変わりません`;
    if (o.cap && o.cap > 0) return `1 秒 ${o.cap} 回まで${o.screenMax ? `（この iPhone は ${o.screenMax} 回まで出せます）` : ""}`;
    return "設定しています…";
}

/** 裏に回ったときに、いまメモリを返してよいか */
export function shouldTrimNow(now: number, lastTrimAt: number, gap = TRIM_GAP_MS) {
    return !(lastTrimAt > 0) || now - lastTrimAt >= gap;
}

interface ThemeLike { preset: string; customBase: string; gradient: boolean; activeImage: string; }
export type SavedTheme = Pick<ThemeLike, "preset" | "customBase" | "gradient" | "activeImage">;

/** 真っ黒の背景になっているか（グラデーションと写真もない） */
export function isOledBlack(theme: ThemeLike) {
    return theme.preset === "custom" && theme.customBase.toLowerCase() === OLED_BLACK && !theme.gradient && !theme.activeImage;
}

/** 真っ黒にするための変更と、元に戻すために覚えておく値 */
export function oledPatch(theme: ThemeLike): { patch: Partial<ThemeLike>; saved: SavedTheme; } {
    return {
        patch: { preset: "custom", customBase: OLED_BLACK, gradient: false, activeImage: "" },
        saved: { preset: theme.preset, customBase: theme.customBase, gradient: theme.gradient, activeImage: theme.activeImage }
    };
}

/** 覚えておいた値が使えるか */
export function savedTheme(value: unknown): SavedTheme | null {
    if (!value || typeof value !== "object") return null;
    const v = value as Record<string, unknown>;
    if (typeof v.preset !== "string" || typeof v.customBase !== "string" || typeof v.gradient !== "boolean" || typeof v.activeImage !== "string") return null;
    return { preset: v.preset, customBase: v.customBase, gradient: v.gradient, activeImage: v.activeImage };
}

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// チャットの見た目：メンションされた行の左の線と地を、テーマのアクセントにそろえる。
//
// Discord 357.1 の JS の束には、メンションされた行の地の色の名前（MESSAGE_MENTIONED_BACKGROUND_DEFAULT）はあるが、
// 左の線の色の名前は見当たらない。線の色は、行のデータの backgroundHighlight（{ backgroundColor, gutterColor }）で
// ネイティブに渡されているので、行を作る関数の戻り値で替える（api/messageRows）。
// 替えるのは、線が Discord のメンションの黄色（だいたい #f0b232）のときだけ。自動モデレーションの赤などは変えない。
// 項目がない版や、色の形（数か文字）が分からないときは何もしない。

import { addRowTransform, setRowField } from "../api/messageRows";
import { isObject } from "../lib/describe";
import { parseColor, type Palette } from "./colors";

export const chatRowsState = {
    status: "止まっている",
    /** backgroundHighlight を持つ行を見た数 */
    seen: 0,
    /** 線と地をアクセントにした数 */
    recolored: 0,
    /** 最初に見た backgroundHighlight の形（診断用） */
    sample: ""
};

/** 0xAARRGGBB の数（React Native の processColor が iOS で返す形）を読む */
function readNativeColor(value: number) {
    const n = value >>> 0;
    return { rgb: [n >>> 16 & 255, n >>> 8 & 255, n & 255] as [number, number, number], alpha: (n >>> 24 & 255) / 255 };
}

/** 色を 0xAARRGGBB の数にする */
export function nativeColorInt(value: string): number | undefined {
    const c = parseColor(value);
    if (!c) return undefined;
    const [r, g, b] = c.rgb.map(v => Math.round(Math.min(255, Math.max(0, v))));
    const a = Math.round(Math.min(1, Math.max(0, c.alpha)) * 255);
    return ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
}

/** 16 進（半透明なら #rrggbbaa）にする */
function hexColor(value: string): string | undefined {
    const c = parseColor(value);
    if (!c) return undefined;
    const hex = "#" + c.rgb.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
    return c.alpha >= 1 ? hex : hex + Math.round(c.alpha * 255).toString(16).padStart(2, "0");
}

/** Discord のメンションの黄色（色相 30〜55°、鮮やか）か */
export function isMentionAmber(value: unknown): boolean {
    const c = typeof value === "number" ? readNativeColor(value) : typeof value === "string" ? parseColor(value) : undefined;
    if (!c) return false;
    const [r, g, b] = c.rgb.map(v => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min < 0.25 || max < 0.5) return false;
    const d = max - min;
    const hue = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    return hue >= 30 && hue <= 55;
}

/** 元の値と同じ形（数か文字）で色を作る。形が分からなければ undefined */
function sameShape(current: unknown, color: string) {
    if (typeof current === "number") return nativeColorInt(color);
    if (typeof current === "string") return hexColor(color);
    return undefined;
}

/**
 * メンションの行の backgroundHighlight の、線（gutterColor）と地（backgroundColor）を替えた写しを返す。
 * メンションの黄色でないとき、形が分からないときは undefined
 */
export function recolorHighlight(highlight: unknown, gutter: string, background: string): Record<string, unknown> | undefined {
    if (!isObject(highlight) || !isMentionAmber(highlight.gutterColor)) return undefined;
    const nextGutter = sameShape(highlight.gutterColor, gutter);
    if (nextGutter === undefined) return undefined;
    const out: Record<string, unknown> = { ...highlight, gutterColor: nextGutter };
    const nextBackground = sameShape(highlight.backgroundColor, background);
    if (nextBackground !== undefined) out.backgroundColor = nextBackground;
    return out;
}

let installed = false;

/** メンションの行の色を替える変換を登録する（いまのパレットを、行を作るたびに読む） */
export function installChatRows(currentPalette: () => Palette | null) {
    if (installed) return;
    installed = true;
    chatRowsState.status = "行を作る関数を待っています";
    addRowTransform(row => {
        const message = row.message;
        const highlight = message?.backgroundHighlight;
        if (highlight == null) return;
        chatRowsState.seen++;
        if (!chatRowsState.sample) {
            try { chatRowsState.sample = JSON.stringify(highlight).slice(0, 160); } catch { chatRowsState.sample = typeof highlight; }
        }
        const p = currentPalette();
        if (!p || !p.mention) return;
        const next = recolorHighlight(highlight, p.accent, p.mention);
        if (next && setRowField(message, "backgroundHighlight", next)) {
            chatRowsState.recolored++;
            chatRowsState.status = "メンションの行をアクセントにしています";
        }
    }, { name: "チャットの見た目（メンションの行）", order: 50 });
}

/** 診断の 1 行 */
export function chatRowsReport() {
    return `  チャットの見た目: ${chatRowsState.status} / メンションなどの行 ${chatRowsState.seen} 行、アクセントにした ${chatRowsState.recolored} 行${chatRowsState.sample ? ` / 形 ${chatRowsState.sample}` : ""}`;
}

/** 試験用 */
export function resetChatRowsForTesting() {
    installed = false;
    chatRowsState.status = "止まっている";
    chatRowsState.seen = 0;
    chatRowsState.recolored = 0;
    chatRowsState.sample = "";
}

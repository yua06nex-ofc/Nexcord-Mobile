/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の画面の色。選んだテーマに合わせて、SettingsPanel が描くたびに塗り直す（Discord の色のままなら Nexcord の紺）。
// プラグインの画面からも使うので、SettingsPanel とは別のファイルに置く（読み込みが輪にならないように）。
// base はテーマの bg1（Discord の設定の画面の地の色）、card は bg3（設定の行のまとまりの色）と同じ段差にしてある。

export const COLORS = { base: "#0f1530", card: "#18203f", border: "#26305a", accent: "#6f86ff", text: "#f2f3f5", muted: "#a3abc8", danger: "#f0475a" };

export type PanelColors = typeof COLORS;

/** #rrggbb（#rgb も）を rgba(…) にする。読めない色はそのまま返す */
export function withAlpha(color: string, alpha: number) {
    let hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1];
    if (!hex) return color;
    if (hex.length === 3) hex = hex.split("").map(ch => ch + ch).join("");
    const n = parseInt(hex, 16);
    return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${alpha})`;
}

/** COLORS から作る、うすい色（行の区切り・押したとき・アクセントの淡い地・入力欄） */
export function tones(c: PanelColors = COLORS) {
    return {
        separator: withAlpha(c.text, 0.09),
        pressed: withAlpha(c.text, 0.06),
        accentSoft: withAlpha(c.accent, 0.16),
        field: withAlpha(c.text, 0.06),
        faint: withAlpha(c.muted, 0.7)
    };
}

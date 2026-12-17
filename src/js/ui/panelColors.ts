/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の画面の色。落ち着いた灰色の地に、選んだテーマのアクセントを淡くした「選んでいる色」を合わせる
// （Nexcord-Settings-Kit の見本と同じ組み立て）。SettingsPanel が描くたびに、選んだテーマで塗り直す。
// プラグインの画面からも使うので、SettingsPanel とは別のファイルに置く（読み込みが輪にならないように）。

export const COLORS = {
    /** 画面の地 */
    base: "#121315",
    /** まとまり（カード）の地 */
    card: "#1b1c1f",
    /** 選択肢のタイルの地 */
    tile: "#222326",
    /** 枠の線 */
    border: "#343539",
    /** テーマのアクセントの色（プラグインの画面で使う、はっきりした色） */
    accent: "#6f86ff",
    /** 選んでいるものの色（アクセントを淡くしたもの。設定の画面で使う） */
    sel: "#c9d0ff",
    /** sel の上に置く文字の色 */
    onSel: "#1d1f2a",
    text: "#f5f3ef",
    muted: "#a6a7ae",
    danger: "#f0475a"
};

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

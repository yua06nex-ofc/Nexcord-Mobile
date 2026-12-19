/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 入力欄の後ろのガラス（ui/ChatGlass.tsx・ui/LiquidGlass.tsx）の様子。診断（theme/index.ts の themeReport）が読む。
// ui と theme の読み込みが輪にならないように、ここには何も読み込まない。

export const glassState = {
    /** Discord の iOS のぼかしの部品（BackgroundBlurFill）：まだ / 見つけた / 形が違う */
    blur: "まだ",
    /** ぼかしの部品のファイルの export の形 */
    blurShape: "",
    /** 描いた回数 */
    renders: 0,
    /** 入力欄の箱の大きさ（幅×高さ）。高すぎるときは描かない */
    size: "",
    /** 描かなかったわけ */
    skipped: "",
    /** tweak に本物のガラス（nexcord.glass:）を頼んだ回数 */
    native: 0
};

export function glassReport() {
    const shape = glassState.blurShape ? `（${glassState.blurShape}）` : "";
    const skipped = glassState.skipped ? ` / 描かなかったわけ ${glassState.skipped}` : "";
    const native = (globalThis as { __NEXCORD_NATIVE__?: { glass?: unknown; }; }).__NEXCORD_NATIVE__?.glass;
    const kind = native === "liquid" ? "本物の Liquid Glass" : native === "blur" ? "iOS のぼかし（iOS 26 より前）" : native === "none" ? "tweak が敷けない" : "tweak が古い（Liquid Glass 風）";
    return `  ガラス: ${kind}・頼んだ ${glassState.native} 回 / 入力欄：ぼかしの部品 ${glassState.blur}${shape} / 描いた ${glassState.renders} 回 / 箱の大きさ ${glassState.size || "まだ"}${skipped}`;
}

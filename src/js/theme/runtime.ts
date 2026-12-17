/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// テーマのうち、起動中に動かすもの：フォントの差し替えと、背景の画像の自動の切り替え。

import { before } from "../api/patcher";
import { getSettings, onSettingsChange, updateSettings } from "../api/settings";
import { isObject } from "../lib/describe";
import { log } from "../logger";
import { byProps, tracked, waitFor } from "../metro";
import { shouldPauseWork } from "../power";
import { imageActive, nextImage, replaceableFont, weightOf } from "./extras";

export const themeRuntimeState = {
    font: "使っていない",
    rotation: "しない"
};

function theme() {
    // index.ts の themeSettings を使うと読み込みが輪になるので、ここでは必要な値だけ読む
    const saved = getSettings().theme;
    const t = isObject(saved) ? saved : {};
    return {
        preset: String(t.preset ?? "nexcord"),
        images: Array.isArray(t.images) ? (t.images as unknown[]).filter((u): u is string => typeof u === "string") : [],
        activeImage: typeof t.activeImage === "string" ? t.activeImage : "",
        rotation: typeof t.rotation === "string" ? t.rotation : "off",
        font: typeof t.font === "string" ? t.font : "",
        fontSpacing: typeof t.fontSpacing === "number" ? t.fontSpacing : 0
    };
}

// ---- フォント ----

/** Text の props の style に、選んだフォントと字の間を足す */
export function withFont(props: any, family: string, spacing: number, flatten: (style: unknown) => any) {
    if (!props) return props;
    let flat: any;
    try { flat = flatten(props.style) ?? {}; } catch { flat = {}; }
    const original = typeof flat.fontFamily === "string" ? flat.fontFamily : undefined;
    if (!replaceableFont(original)) return props;
    const extra: Record<string, unknown> = {};
    if (family) {
        extra.fontFamily = family;
        extra.fontWeight = typeof flat.fontWeight === "string" || typeof flat.fontWeight === "number" ? String(flat.fontWeight) : weightOf(original);
    }
    if (spacing > 0) extra.letterSpacing = (typeof flat.fontSize === "number" ? flat.fontSize : 16) * spacing / 100;
    return { ...props, style: [props.style, extra] };
}

/** React Native の Text を包んで、フォントを変える（起動のときに決めたものを使う。変えたら再起動） */
export function installFont() {
    const { font, fontSpacing } = theme();
    if (!font && !(fontSpacing > 0)) return;
    themeRuntimeState.font = "React Native の Text を待っています";
    waitFor(byProps("View", "Text", "ScrollView", "StyleSheet"), rn => {
        try {
            const Text = rn.Text;
            const flatten = (style: unknown) => rn.StyleSheet?.flatten?.(style);
            const change = (args: any[]) => [withFont(args[0], font, fontSpacing, flatten), ...args.slice(1)];
            if (Text && typeof Text.render === "function") {
                before(Text, "render", change);
                themeRuntimeState.font = `${font || "Discord のまま"}（字の間 ${fontSpacing}）：Text.render を包んだ`;
                return;
            }
            if (typeof Text === "function") {
                for (const mod of tracked.values()) {
                    const exports: any = mod.publicModule?.exports;
                    if (mod.isInitialized && exports?.default === Text) {
                        before(exports, "default", change);
                        themeRuntimeState.font = `${font || "Discord のまま"}（字の間 ${fontSpacing}）：Text のモジュールを包んだ`;
                        return;
                    }
                }
            }
            themeRuntimeState.font = `Text の形が違う（${typeof Text}）`;
        } catch (err) {
            themeRuntimeState.font = "包めなかった";
            log("warn", "フォントを変えられませんでした", err);
        }
    });
}

// ---- 背景の画像の切り替え ----

let timer: ReturnType<typeof setInterval> | undefined;
let lastRotation = "";

function showNext(random: boolean) {
    const t = theme();
    if (!imageActive(t) || t.images.length < 2) return;
    const next = nextImage(t.images, t.activeImage, random);
    if (next && next !== t.activeImage) updateSettings(s => { s.theme = { ...(isObject(s.theme) ? s.theme : {}), activeImage: next }; });
}

function restartRotation() {
    const { rotation } = theme();
    if (rotation === lastRotation) return;
    lastRotation = rotation;
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    const minutes = Number(rotation);
    // 節電中（裏にいる間・低電力モード）は切り替えない。見えないときに写真を読み込むと電池を使う
    if (minutes > 0) timer = setInterval(() => { if (!shouldPauseWork()) showNext(false); }, minutes * 60_000);
    themeRuntimeState.rotation = minutes > 0 ? `${minutes} 分ごと` : rotation === "start" ? "起動のたび" : "しない";
}

export function installRotation() {
    if (theme().rotation === "start") showNext(true);
    restartRotation();
    onSettingsChange(restartRotation);
}

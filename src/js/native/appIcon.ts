/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// アプリのアイコンを替える（tweak/Sources/Media.m に頼む。tweak 0.0.15 から）。
// アイコンの絵は IPA に入っている（scripts/ipa/ipa.ts の alternateIcons、名前は NexcordAlt-…）。

import { getSettings, updateSettings } from "../api/settings";
import { requestTweak, tweakSupports } from "./commands";

export interface AppIcon { id: string; label: string; accent: string; }

/** ゆづきさんが作った Nexcord のアイコン（並びと色は presets.json のとおり）。Original が最初のアイコン */
export const APP_ICONS: readonly AppIcon[] = [
    { id: "Original", label: "オリジナル", accent: "#7985ff" },
    { id: "Sakura", label: "さくら", accent: "#fd72be" },
    { id: "Lagoon", label: "ラグーン", accent: "#26d2ba" },
    { id: "Carbon", label: "カーボン", accent: "#8992a5" },
    { id: "Ember", label: "エンバー", accent: "#ff6946" },
    { id: "Frost", label: "フロスト", accent: "#63abff" },
    { id: "Lemon", label: "レモン", accent: "#ffc129" },
    { id: "Arcade", label: "アーケード", accent: "#bc64ff" }
];

export const canSetAppIcon = () => tweakSupports("setAppIcon");

/** IPA の中の名前。Original は最初のアイコンなので、名前なし（空）で戻す */
export const iconFileName = (id: string) => id === "Original" ? "" : `NexcordAlt-${id}`;

/** 一覧に出す小さな絵（リリースのタグの assets/icons） */
export function iconPreviewUri(id: string, version = typeof NEXCORD_VERSION === "string" ? NEXCORD_VERSION : "") {
    return `https://raw.githubusercontent.com/yua06nex-ofc/Nexcord-Mobile/${version ? "v" + version : "main"}/assets/icons/${id}-120.png`;
}

declare const NEXCORD_VERSION: string;

/** tweak（0.0.17 から）が覚えている、Nexcord で選んだアイコン（NexcordAlt-… か primary。選んでいなければ空）。古い tweak では undefined */
function nativeChoice(): string | undefined {
    const value = (globalThis as { __NEXCORD_NATIVE__?: { appIcon?: unknown; }; }).__NEXCORD_NATIVE__?.appIcon;
    return typeof value === "string" ? value : undefined;
}

/** tweak の書き方（NexcordAlt-Sakura・primary）を、一覧の id（Sakura・Original）にする。Nexcord で選んでいなければ "" */
export function iconIdFromNative(value: string) {
    if (value === "primary") return "Original";
    const id = value.startsWith("NexcordAlt-") ? value.slice("NexcordAlt-".length) : "";
    return APP_ICONS.some(i => i.id === id) ? id : "";
}

/** いまのアイコンの id。Discord の画面でアイコンを選び直したときは ""（どれも選んでいない） */
export function currentAppIcon(): string {
    const native = nativeChoice();
    // 起動したあとに Nexcord で替えたものは、設定のほうが新しい
    const id = getSettings().plugins.__appIcon?.id;
    const saved = typeof id === "string" && APP_ICONS.some(i => i.id === id) ? id : "";
    if (native === undefined) return saved || "Original";
    if (changedThisSession && saved) return saved;
    return iconIdFromNative(native);
}

let changedThisSession = false;

export async function setAppIcon(id: string) {
    if (!APP_ICONS.some(i => i.id === id)) return { ok: false, error: "知らないアイコンです" };
    const result = await requestTweak("setAppIcon", { name: iconFileName(id) }, 60_000);
    if (result.ok) {
        changedThisSession = true;
        updateSettings(s => { s.plugins.__appIcon = { ...s.plugins.__appIcon, id }; });
    }
    return result;
}

/**
 * tweak 0.0.16 までは、Nexcord で選んだアイコンを tweak が覚えていなかった（そのため Discord に戻された）。
 * 新しい tweak で初めて起動したときに 1 回だけ、設定に残っているアイコンを選び直して tweak に覚えさせる。
 */
export function adoptSavedAppIcon() {
    const native = nativeChoice();
    const app = getSettings().plugins.__appIcon;
    const id = typeof app?.id === "string" ? app.id : "";
    if (native === undefined || native !== "" || !id || app?.adopted || !canSetAppIcon()) return;
    updateSettings(s => { s.plugins.__appIcon = { ...s.plugins.__appIcon, adopted: true }; });
    if (id === "Original") return;
    void setAppIcon(id);
}

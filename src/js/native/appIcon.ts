/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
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

export function currentAppIcon() {
    const id = getSettings().plugins.__appIcon?.id;
    return typeof id === "string" && APP_ICONS.some(i => i.id === id) ? id : "Original";
}

export async function setAppIcon(id: string) {
    if (!APP_ICONS.some(i => i.id === id)) return { ok: false, error: "知らないアイコンです" };
    const result = await requestTweak("setAppIcon", { name: iconFileName(id) }, 60_000);
    if (result.ok) updateSettings(s => { s.plugins.__appIcon = { ...s.plugins.__appIcon, id }; });
    return result;
}

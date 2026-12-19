/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/nexcord/store/StoreTab.tsx の棚の並びの移植。
 */

import type { PluginDef } from "../api/plugins";
import { pluginTitle } from "./pluginNames";

export interface Shelf { id: string; title: string; note: string; plugins: readonly string[]; }

/** Windows 版のストアと同じ棚（並びも同じ） */
export const SHELVES: readonly Shelf[] = [
    { id: "nexcord", title: "Nexcord オリジナル", note: "Nexcord のために作った機能です。", plugins: ["MireiAI", "NexcordTheme", "NexcordShield", "NexcordLite", "NexcordNoPromos", "NexcordNavigator", "NexcordProfiles", "NexcordPcSync", "NexcordNotifyRules", "NexcordHub"] },
    { id: "daily", title: "毎日の便利機能", note: "チャットや通話がちょっと楽になります。", plugins: ["MessageClickActions", "BetterFolders", "PinDMs", "Translate", "ImageZoom", "ReverseImageSearch", "CallTimer", "QuickReply", "KeywordNotify", "Timezones", "VolumeBooster", "FileUpload"] },
    { id: "looks", title: "見た目", note: "画面を見やすく、好みの見た目にします。", plugins: ["RoleColorEverywhere", "BetterRoleDot", "ShowMeYourName", "PlatformIndicators", "TypingIndicator", "WhoReacted", "Declutter", "FixImagesQuality"] },
    { id: "privacy", title: "プライバシー", note: "送る情報を減らして、余計な表示を消します。", plugins: ["ClearURLs", "AnonymiseFileNames", "NoNitroUpsell"] },
    { id: "developer", title: "開発者向け", note: "BOT 作りやデバッグに役立ちます。", plugins: ["ViewRaw", "PermissionsViewer", "MessageLatency", "BotDeveloperTools", "ConsoleShortcuts", "BetterSessions"] }
];

/** iOS 版ではプラグインではなく、Nexcord に組み込んである機能 */
export const BUILT_IN: Record<string, string> = {
    NexcordTheme: "色・グラデーション・背景の画像・フォント。押すとテーマの設定を開きます"
};

export type ShelfItem =
    | { kind: "plugin"; name: string; plugin: PluginDef; }
    | { kind: "builtIn"; name: string; detail: string; }
    | { kind: "soon"; name: string; };

/** 棚に並べるもの。iOS 版にあるものはプラグイン、ないものは「準備中」。棚にない iOS のプラグインは「そのほか」に入れる */
export function buildShelves(available: readonly PluginDef[], query = ""): (Shelf & { items: ShelfItem[]; })[] {
    const q = query.trim().toLowerCase();
    const byName = new Map(available.map(p => [p.name, p]));
    const match = (name: string, text = "") => !q || name.toLowerCase().includes(q) || pluginTitle(name).toLowerCase().includes(q) || text.toLowerCase().includes(q);
    const shelved = new Set(SHELVES.flatMap(s => s.plugins));
    const others: Shelf = { id: "others", title: "そのほか", note: "iOS 版で使える、そのほかのプラグインです。", plugins: available.filter(p => !shelved.has(p.name)).map(p => p.name) };

    return [...SHELVES, others].map(shelf => ({
        ...shelf,
        items: shelf.plugins.flatMap((name): ShelfItem[] => {
            const plugin = byName.get(name);
            if (plugin) return match(name, plugin.description) ? [{ kind: "plugin", name, plugin }] : [];
            if (BUILT_IN[name]) return match(name, BUILT_IN[name]) ? [{ kind: "builtIn", name, detail: BUILT_IN[name] }] : [];
            return match(name) ? [{ kind: "soon", name }] : [];
        })
    })).filter(shelf => shelf.items.length);
}

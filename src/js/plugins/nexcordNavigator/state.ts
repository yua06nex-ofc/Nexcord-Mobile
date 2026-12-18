/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネルのピン留め・最近開いたチャンネル・自分のフォルダ・サーバーを開いた回数。設定に保存する。
// 最近のものと回数はチャンネルを開くたびに変わるので、書くのはまとめて 5 秒後（設定の保存は iPhone に書くので、回数を減らす）。

import { getSettings, updateSettings } from "../../api/settings";
import { addRecent, countUsage, newFolder, readFolders, readKeys, readUsage, renameFolder, type SavedFolder, toggleGuild, togglePin } from "./data";

export const NAME = "NexcordNavigator";
const SAVE_DELAY_MS = 5000;

let recentCache: string[] | null = null;
let usageCache: Record<string, number> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function emit() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

export function onKeysChange(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

const raw = () => (getSettings().plugins[NAME] ?? {}) as Record<string, unknown>;

function save(patch: Record<string, unknown>) {
    updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], ...patch }; });
}

export function pins() {
    return readKeys(raw().pins);
}

/** ピン留めを付けたり外したりする。付けたら true */
export function togglePinned(key: string) {
    const next = togglePin(pins(), key);
    save({ pins: next });
    emit();
    return next.includes(key);
}

export function recents() {
    if (!recentCache) recentCache = readKeys(raw().recent);
    return recentCache;
}

export function noteRecent(key: string) {
    const current = recents();
    const next = addRecent(current, key);
    if (next.length === current.length && next.every((k, i) => k === current[i])) return;
    recentCache = next;
    emit();
    if (!saveTimer) saveTimer = setTimeout(flushRecents, SAVE_DELAY_MS);
}

export function flushRecents() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = undefined;
    const patch: Record<string, unknown> = {};
    if (recentCache) {
        const saved = readKeys(raw().recent);
        if (saved.length !== recentCache.length || !saved.every((k, i) => k === recentCache![i])) patch.recent = recentCache;
    }
    if (usageCache && JSON.stringify(readUsage(raw().usage)) !== JSON.stringify(usageCache)) patch.usage = usageCache;
    if (Object.keys(patch).length) save(patch);
}

// ---- サーバーを開いた回数（自動のフォルダ「よく使う」） ----

export function usage() {
    if (!usageCache) usageCache = readUsage(raw().usage);
    return usageCache;
}

export function noteGuildUsage(guildId: string) {
    usageCache = countUsage(usage(), guildId);
    if (!saveTimer) saveTimer = setTimeout(flushRecents, SAVE_DELAY_MS);
}

// ---- 自分のフォルダ ----

export function folders() {
    return readFolders(raw().folders);
}

function saveFolders(next: SavedFolder[]) {
    save({ folders: next });
    emit();
}

/** 新しいフォルダを作る。作ったフォルダを返す */
export function createFolder(guildIds: string[] = []) {
    const current = folders();
    const folder = { ...newFolder(current), guildIds: [...new Set(guildIds)] };
    saveFolders([...current, folder]);
    return folder;
}

export function updateFolder(id: string, change: (folder: SavedFolder) => SavedFolder) {
    const current = folders();
    const index = current.findIndex(f => f.id === id);
    if (index < 0) return undefined;
    const next = [...current];
    next[index] = change(current[index]);
    saveFolders(readFolders(next));
    return next[index];
}

/** フォルダにサーバーを入れたり出したりする。入れたら true、フォルダがなければ undefined */
export function toggleFolderGuild(id: string, guildId: string) {
    let added: boolean | undefined;
    updateFolder(id, folder => {
        const result = toggleGuild(folder, guildId);
        added = result.added;
        return result.folder;
    });
    return added;
}

export function renameSavedFolder(id: string, name: string) {
    return updateFolder(id, folder => renameFolder(folder, name));
}

export function deleteFolder(id: string) {
    saveFolders(folders().filter(f => f.id !== id));
}

export function resetNavigatorStateForTesting() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = undefined;
    recentCache = null;
    usageCache = null;
    listeners.clear();
}

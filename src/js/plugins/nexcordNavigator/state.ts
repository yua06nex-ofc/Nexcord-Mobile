/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネルのピン留めと、最近開いたチャンネル。設定に保存する。
// 最近のものはチャンネルを開くたびに変わるので、書くのはまとめて 5 秒後（設定の保存は iPhone に書くので、回数を減らす）。

import { getSettings, updateSettings } from "../../api/settings";
import { addRecent, readKeys, togglePin } from "./data";

export const NAME = "NexcordNavigator";
const SAVE_DELAY_MS = 5000;

let recentCache: string[] | null = null;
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
    if (!recentCache) return;
    const saved = readKeys(raw().recent);
    if (saved.length === recentCache.length && saved.every((k, i) => k === recentCache![i])) return;
    save({ recent: recentCache });
}

export function resetNavigatorStateForTesting() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = undefined;
    recentCache = null;
    listeners.clear();
}

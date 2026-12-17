/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// tweak から届く知らせ（NexcordBridge.onNativeEvent(name, payload)）。
// ホーム画面のメニューが押された（shortcut）、低電力モードが切り替わった（power）など。

type Listener = (payload: Record<string, unknown>) => void;

const listeners = new Map<string, Set<Listener>>();

/** 知らせを待つ。やめるための関数を返す */
export function onNativeEvent(name: string, listener: Listener) {
    let set = listeners.get(name);
    if (!set) listeners.set(name, set = new Set());
    set.add(listener);
    return () => { set.delete(listener); };
}

/** NexcordBridge.onNativeEvent から呼ばれる */
export function emitNativeEvent(name: unknown, payload: unknown) {
    const set = listeners.get(String(name));
    if (!set) return false;
    const value = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
    for (const listener of set) {
        try { listener(value); } catch { }
    }
    return true;
}

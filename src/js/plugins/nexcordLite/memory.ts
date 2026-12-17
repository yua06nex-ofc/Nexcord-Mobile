/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 軽量モードの数字の扱い（tweak の返事を読む・MB の書き方・「何分前」）

export interface TrimRecord { before: number; after: number; freed: number; at: number; background: boolean; }

export function megabytes(bytes: number | null | undefined) {
    return typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0 ? `${Math.round(bytes / 1048576).toLocaleString()} MB` : "測れません";
}

/** tweak の返事から、返した記録を取り出す */
export function trimRecord(value: unknown): TrimRecord | null {
    if (!value || typeof value !== "object") return null;
    const v = value as Record<string, unknown>;
    if (!["before", "after", "freed", "at"].every(k => typeof v[k] === "number" && Number.isFinite(v[k]))) return null;
    return { before: v.before as number, after: v.after as number, freed: v.freed as number, at: v.at as number, background: v.background === true };
}

/** 「3 分前」のような書き方 */
export function ago(at: number, now = Date.now()) {
    const minutes = Math.max(0, Math.floor((now - at) / 60000));
    if (minutes < 1) return "たった今";
    if (minutes < 60) return `${minutes} 分前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} 時間前`;
    return `${Math.floor(hours / 24)} 日前`;
}

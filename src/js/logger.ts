/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

type Level = "info" | "warn" | "error";

// nexcord.js は React Native の初期化より前に動くため、console がまだない場合がある。
// そのときは Hermes に用意されている nativeLoggingHook を使う。
const nativeLog = (globalThis as { nativeLoggingHook?: (msg: string, level: number) => void; }).nativeLoggingHook;
const LEVELS: Record<Level, number> = { info: 1, warn: 2, error: 3 };

const lines: string[] = [];
const MAX_LINES = 500;

export function log(level: Level, ...parts: unknown[]) {
    const text = `[Nexcord] ${parts.map(p => p instanceof Error ? `${p.message}\n${p.stack ?? ""}` : String(p)).join(" ")}`;
    lines.push(`${new Date().toISOString()} ${level.toUpperCase()} ${text}`);
    if (lines.length > MAX_LINES) lines.shift();

    if (typeof console !== "undefined") console[level](text);
    else nativeLog?.(text, LEVELS[level]);
}

/** DevTools タブで表示するための直近のログ */
export function recentLogs() {
    return lines.slice();
}

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// tweak への頼みごと（tweak/Sources/Commands.m）。
// SettingsManager で NSUserDefaults の "nexcord.command" に書くと、tweak が見て実行する。
// 結果を返す操作（写真を選ぶなど）は、tweak が NexcordBridge.onNativeResult(id, result) を呼んで返す。

import { getNativeModule } from "./modules";

export type TweakCommand = "reload" | "menu" | "pickImage" | "shareFile" | "deleteBackground" | "setAppIcon" | "trimMemory" | "memoryUsage" | "setShortcuts" | "takeShortcut" | "powerState" | "setFrameCap";

let counter = 0;

/** tweak がその操作を受け付けるか（reload・menu は tweak 0.0.14、写真とファイルは 0.0.15、メモリ・ホーム画面のメニュー・電池は 0.0.16 から） */
export function tweakSupports(action: TweakCommand) {
    const native = (globalThis as { __NEXCORD_NATIVE__?: { commands?: unknown; }; }).__NEXCORD_NATIVE__;
    return Array.isArray(native?.commands) && native.commands.includes(action);
}

/**
 * 続けて書くときにあける間。tweak は書かれたあとにメインのスレッドで読むので、すぐ次を書くと前の頼みごとが上書きされて消える。
 * 起動したときに電池の様子・画面の書き換えの上限・ホーム画面のメニューを続けて頼むので、順番に間をあけて書く。
 */
const WRITE_GAP_MS = 300;
let nextWriteAt = 0;

function write(id: string, action: TweakCommand, payload?: Record<string, unknown>) {
    const manager = getNativeModule("SettingsManager")?.module as { setValues?: (values: Record<string, unknown>) => void; } | undefined;
    if (typeof manager?.setValues !== "function") return false;
    const value = { "nexcord.command": JSON.stringify(payload ? { id, action, payload } : { id, action }) };
    const now = Date.now();
    const wait = Math.max(0, nextWriteAt - now);
    nextWriteAt = now + wait + WRITE_GAP_MS;
    if (wait) {
        setTimeout(() => {
            try { manager.setValues!(value); } catch { }
        }, wait);
        return true;
    }
    try {
        manager.setValues(value);
        return true;
    } catch {
        return false;
    }
}

/** tweak に頼む。頼めなければ false */
export function sendTweakCommand(action: TweakCommand, payload?: Record<string, unknown>) {
    if (!tweakSupports(action)) return false;
    return write(`${Date.now()}-${++counter}`, action, payload);
}

export interface NativeResult { ok: boolean; cancelled?: boolean; error?: string; [key: string]: unknown; }

const pending = new Map<string, { resolve: (result: NativeResult) => void; timer: ReturnType<typeof setTimeout>; }>();

/** tweak に頼んで、結果を待つ。頼めないときや、時間切れのときは ok: false */
export function requestTweak(action: TweakCommand, payload: Record<string, unknown> = {}, timeoutMs = 10 * 60_000): Promise<NativeResult> {
    if (!tweakSupports(action)) return Promise.resolve({ ok: false, error: "unsupported" });
    const id = `${Date.now()}-${++counter}`;
    return new Promise(resolve => {
        const timer = setTimeout(() => {
            pending.delete(id);
            resolve({ ok: false, error: "timeout" });
        }, timeoutMs);
        pending.set(id, { resolve, timer });
        if (!write(id, action, payload)) {
            clearTimeout(timer);
            pending.delete(id);
            resolve({ ok: false, error: "unsupported" });
        }
    });
}

/** NexcordBridge.onNativeResult から呼ばれる */
export function handleNativeResult(id: unknown, result: unknown) {
    const entry = pending.get(String(id));
    if (!entry) return false;
    pending.delete(String(id));
    clearTimeout(entry.timer);
    const value = result && typeof result === "object" ? result as NativeResult : { ok: false };
    entry.resolve({ ...value, ok: value.ok === true });
    return true;
}

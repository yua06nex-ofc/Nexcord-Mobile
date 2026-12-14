/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// tweak への頼みごと（tweak/Sources/Commands.m）。
// SettingsManager で NSUserDefaults の "nexcord.command" に書くと、tweak が見て実行する。
// 結果を返す操作（写真を選ぶなど）は、tweak が NexcordBridge.onNativeResult(id, result) を呼んで返す。

import { getNativeModule } from "./modules";

export type TweakCommand = "reload" | "menu" | "pickImage" | "shareFile" | "deleteBackground" | "setAppIcon";

let counter = 0;

/** tweak がその操作を受け付けるか（reload・menu は tweak 0.0.14、写真とファイルは 0.0.15 から） */
export function tweakSupports(action: TweakCommand) {
    const native = (globalThis as { __NEXCORD_NATIVE__?: { commands?: unknown; }; }).__NEXCORD_NATIVE__;
    return Array.isArray(native?.commands) && native.commands.includes(action);
}

function write(id: string, action: TweakCommand, payload?: Record<string, unknown>) {
    const manager = getNativeModule("SettingsManager")?.module as { setValues?: (values: Record<string, unknown>) => void; } | undefined;
    if (typeof manager?.setValues !== "function") return false;
    try {
        manager.setValues({ "nexcord.command": JSON.stringify(payload ? { id, action, payload } : { id, action }) });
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

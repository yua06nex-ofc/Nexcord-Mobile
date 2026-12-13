/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// tweak への頼みごと（tweak/Sources/Commands.m）。
// SettingsManager で NSUserDefaults の "nexcord.command" に書くと、tweak が見て実行する。

import { getNativeModule } from "./modules";

export type TweakCommand = "reload" | "menu";

let counter = 0;

/** tweak がその操作を受け付けるか（tweak 0.0.14 から） */
export function tweakSupports(action: TweakCommand) {
    const native = (globalThis as { __NEXCORD_NATIVE__?: { commands?: unknown; }; }).__NEXCORD_NATIVE__;
    return Array.isArray(native?.commands) && native.commands.includes(action);
}

/** tweak に頼む。頼めなければ false */
export function sendTweakCommand(action: TweakCommand) {
    if (!tweakSupports(action)) return false;
    const manager = getNativeModule("SettingsManager")?.module as { setValues?: (values: Record<string, unknown>) => void; } | undefined;
    if (typeof manager?.setValues !== "function") return false;
    try {
        manager.setValues({ "nexcord.command": JSON.stringify({ id: `${Date.now()}-${++counter}`, action }) });
        return true;
    } catch {
        return false;
    }
}

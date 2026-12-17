/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 触覚（タップしたときの小さな振動）。Discord 自身の HapticUtils（triggerHapticFeedback）を借りるので、
// Discord の設定で触覚を切っていれば鳴らない。見つからなければ何もしない。

import { byProps, find } from "../metro";

export type HapticKind = "light" | "medium" | "success" | "selection";

/** Discord 357 の HapticFeedbackTypes にあると確かめた種類だけを使う（知らない値をネイティブに渡さないように） */
const NAMES: Record<HapticKind, string> = {
    light: "IMPACT_LIGHT",
    medium: "IMPACT_MEDIUM",
    success: "IMPACT_MEDIUM",
    selection: "IMPACT_LIGHT"
};

let cached: { trigger: (type: unknown) => unknown; types?: Record<string, unknown>; } | null | undefined;

function haptics() {
    if (cached !== undefined) return cached;
    try {
        const mod = find(byProps("triggerHapticFeedback"));
        if (typeof mod?.triggerHapticFeedback !== "function") return null;
        const types = mod.HapticFeedbackTypes ?? find(byProps("IMPACT_LIGHT", "IMPACT_MEDIUM"));
        if (!types) return null;
        cached = { trigger: mod.triggerHapticFeedback.bind(mod), types };
        return cached;
    } catch {
        return null;
    }
}

export function haptic(kind: HapticKind = "light") {
    const h = haptics();
    if (!h) return false;
    const type = h.types?.[NAMES[kind]];
    if (type === undefined) return false;
    try {
        h.trigger(type);
        return true;
    } catch {
        return false;
    }
}

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// NexcordTweak（ネイティブ）から JS を呼ぶ入口。
// React Native の RN$registerCallableModule に「NexcordBridge」を登録し、tweak は
// -[RCTInstance callFunctionOnJSModule:method:args:] で呼ぶ。

import { log } from "../logger";

export const BRIDGE_NAME = "NexcordBridge";

export type BridgeHandlers = Record<string, (...args: any[]) => unknown>;

/** 登録できたら true。同じ名前は最初の登録だけが有効なので、1 回だけ呼ぶ */
export function registerBridge(handlers: BridgeHandlers) {
    const register = (globalThis as { RN$registerCallableModule?: (name: string, factory: () => unknown) => void; }).RN$registerCallableModule;
    if (typeof register !== "function") return false;

    // 例外が漏れると Discord 全体のエラーになるので、ここで止める
    const safe: BridgeHandlers = {};
    for (const [name, fn] of Object.entries(handlers)) {
        safe[name] = (...args) => {
            try {
                return fn(...args);
            } catch (err) {
                log("error", `NexcordBridge.${name} でエラー`, err);
                return undefined;
            }
        };
    }
    try {
        register(BRIDGE_NAME, () => safe);
        return true;
    } catch (err) {
        log("warn", "NexcordBridge を登録できませんでした", err);
        return false;
    }
}

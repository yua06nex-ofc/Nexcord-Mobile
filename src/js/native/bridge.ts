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

/**
 * 例外を外へ漏らさない入口を作る。ループの中で関数を作らない
 * （Hermes では、どの名前で呼ばれても最後に登録した処理になるため。api/patcher.ts を参照）
 */
function guardHandler(name: string, fn: (...args: any[]) => unknown) {
    return (...args: any[]) => {
        try {
            return fn(...args);
        } catch (err) {
            log("error", `NexcordBridge.${name} でエラー`, err);
            return undefined;
        }
    };
}

/** 登録できたら true。同じ名前は最初の登録だけが有効なので、1 回だけ呼ぶ */
export function registerBridge(handlers: BridgeHandlers) {
    const register = (globalThis as { RN$registerCallableModule?: (name: string, factory: () => unknown) => void; }).RN$registerCallableModule;
    if (typeof register !== "function") return false;

    // 例外が漏れると Discord 全体のエラーになるので、ここで止める
    const safe: BridgeHandlers = {};
    for (const [name, fn] of Object.entries(handlers)) safe[name] = guardHandler(name, fn);
    try {
        register(BRIDGE_NAME, () => safe);
        return true;
    } catch (err) {
        log("warn", "NexcordBridge を登録できませんでした", err);
        return false;
    }
}

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * オブジェクトのプロパティを書き換える。書き換えられたら true。
 * Discord のモジュールの exports は、読み取り専用の getter（ES モジュールの変換結果）のことがあるので、
 * ふつうの代入が効かなければ defineProperty で置き直す。
 */
export function setProperty(target: any, key: PropertyKey, value: unknown): boolean {
    try {
        target[key] = value;
    } catch { }
    if (target[key] === value) return true;

    const desc = Object.getOwnPropertyDescriptor(target, key);
    if (desc && !desc.configurable) return false;
    try {
        Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: desc?.enumerable ?? true });
    } catch {
        return false;
    }
    return target[key] === value;
}

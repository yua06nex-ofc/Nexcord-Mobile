/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 診断用：Discord の中身（モジュールの export やオブジェクト）を短い文字列にする

import { nameOf } from "../metro";

export function isObject(value: unknown): value is Record<string, any> {
    return !!value && typeof value === "object";
}

/** オブジェクトの持ち物（自分のものと、クラスのメソッド）の名前 */
export function memberNames(value: any) {
    const names = new Set<string>(Object.keys(value));
    let proto = Object.getPrototypeOf(value);
    for (let depth = 0; proto && proto !== Object.prototype && depth < 3; depth++, proto = Object.getPrototypeOf(proto)) {
        for (const name of Object.getOwnPropertyNames(proto)) if (name !== "constructor") names.add(name + "()");
    }
    return [...names];
}

/** 値の中身を浅く書き出す */
export function describeDeep(value: unknown, depth = 2): string {
    if (value === null) return "null";
    if (typeof value === "string") return JSON.stringify(value).slice(0, 40);
    if (typeof value === "function") return `fn:${value.name || "?"}`;
    if (Array.isArray(value)) return `[${value.length}| ${value.slice(0, 3).map(v => describeDeep(v, depth - 1)).join(", ")}]`;
    if (isObject(value)) {
        if (depth <= 0) return "{…}";
        if ("$$typeof" in value) return `<${nameOf((value as any).type) ?? "?"}>`;
        return "{" + Object.keys(value).slice(0, 15).map(k => `${k}:${describeDeep(value[k], depth - 1)}`).join(", ") + "}";
    }
    return String(value);
}

/** モジュールの export を 1 行にする。default がオブジェクトなら中も 1 段見る */
export function describeExports(exports: any) {
    if (!isObject(exports) && typeof exports !== "function") return typeof exports;
    const keys = Object.keys(exports).slice(0, 25);
    let text = `[${keys.map(k => `${k}:${nameOf(exports[k]) ?? typeof exports[k]}`).join(",")}]`;
    if (isObject(exports.default) && !("props" in exports.default)) {
        text += ` default{${memberNames(exports.default).slice(0, 30).join(",")}}`;
    }
    return text;
}

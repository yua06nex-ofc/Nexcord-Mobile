/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * 暗号化に使う安全な乱数の出どころを探す。
 * Hermes には crypto.getRandomValues がないことがあるので、Discord に入っているネイティブの乱数
 * （react-native-get-random-values の RNGetRandomValues、Expo の ExpoCrypto）を順に試し、
 * 見つかったものを crypto.ts の setRandomSource に渡す。どれもなければ暗号化はしない（Math.random では代用しない）。
 * NexcordTweak が SecRandomCopyBytes を渡すようになったら、それが先に使われる。
 */

import { fromBase64 } from "../../lib/encoding";
import { getNativeModule } from "../../native/modules";
import { setRandomSource } from "./crypto";

type Source = (length: number) => Uint8Array;

/** base64 の乱数を返すネイティブの関数を、決まった長さのバイト列を返す関数にする */
export function fromBase64Source(getBase64: (length: number) => unknown): Source {
    return length => {
        const value = getBase64(length);
        if (typeof value !== "string") throw new Error("random source returned no data");
        const bytes = fromBase64(value);
        if (bytes.length < length) throw new Error("random source returned too few bytes");
        return bytes.slice(0, length);
    };
}

function nativeSource(): { name: string; source: Source; } | null {
    const rn = getNativeModule("RNGetRandomValues")?.module as { getRandomBase64?: (length: number) => unknown; } | undefined;
    if (typeof rn?.getRandomBase64 === "function") return { name: "RNGetRandomValues", source: fromBase64Source(n => rn.getRandomBase64!.call(rn, n)) };
    const expo = getNativeModule("ExpoCrypto")?.module as { getRandomBase64String?: (length: number) => unknown; } | undefined;
    if (typeof expo?.getRandomBase64String === "function") return { name: "ExpoCrypto", source: fromBase64Source(n => expo.getRandomBase64String!.call(expo, n)) };
    return null;
}

let found: string | undefined;

/** 使える乱数を探して登録する。見つかった出どころの名前（なければ "なし"）を返す */
export function ensureRandomSource() {
    if (found && found !== "なし") return found;
    const webCrypto = (globalThis as { crypto?: { getRandomValues?: unknown; }; }).crypto;
    if (typeof webCrypto?.getRandomValues === "function") return found = "crypto.getRandomValues";
    try {
        const native = nativeSource();
        if (native) {
            // 一度試して、本当に使えるか確かめる
            if (native.source(16).length === 16) {
                setRandomSource(native.source);
                return found = native.name;
            }
        }
    } catch { }
    return found = "なし";
}

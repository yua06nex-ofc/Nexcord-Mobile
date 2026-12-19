/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Hermes の版によっては TextDecoder や atob/btoa がないため、自前で持つ。

export function utf8Encode(text: string): Uint8Array {
    const out: number[] = [];
    for (const char of text) {
        let code = char.codePointAt(0)!;
        if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd;
        if (code < 0x80) out.push(code);
        else if (code < 0x800) out.push(0xc0 | code >> 6, 0x80 | code & 63);
        else if (code < 0x10000) out.push(0xe0 | code >> 12, 0x80 | code >> 6 & 63, 0x80 | code & 63);
        else out.push(0xf0 | code >> 18, 0x80 | code >> 12 & 63, 0x80 | code >> 6 & 63, 0x80 | code & 63);
    }
    return Uint8Array.from(out);
}

/** 不正な UTF-8 なら例外を投げる（復号結果の確認にも使う） */
export function utf8Decode(bytes: Uint8Array): string {
    let out = "";
    for (let i = 0; i < bytes.length;) {
        const b = bytes[i++];
        // 初期値を入れておく（ループの中の let は、Hermes では前の回の値が残ることがあるため）
        let code = 0, extra = 0, min = 0;
        if (b < 0x80) { out += String.fromCharCode(b); continue; }
        if (b >= 0xc2 && b < 0xe0) { code = b & 31; extra = 1; min = 0x80; }
        else if (b >= 0xe0 && b < 0xf0) { code = b & 15; extra = 2; min = 0x800; }
        else if (b >= 0xf0 && b < 0xf5) { code = b & 7; extra = 3; min = 0x10000; }
        else throw new Error("invalid utf-8");
        if (i + extra > bytes.length) throw new Error("invalid utf-8");
        for (let k = 0; k < extra; k++) {
            const next = bytes[i++];
            if ((next & 0xc0) !== 0x80) throw new Error("invalid utf-8");
            code = code << 6 | next & 63;
        }
        if (code < min || code > 0x10ffff || code >= 0xd800 && code <= 0xdfff) throw new Error("invalid utf-8");
        out += String.fromCodePoint(code);
    }
    return out;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Map([...ALPHABET].map((char, i) => [char, i]));

export function toBase64(bytes: Uint8Array): string {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
        const n = bytes[i] << 16 | (bytes[i + 1] ?? 0) << 8 | (bytes[i + 2] ?? 0);
        out += ALPHABET[n >> 18 & 63] + ALPHABET[n >> 12 & 63]
            + (i + 1 < bytes.length ? ALPHABET[n >> 6 & 63] : "=")
            + (i + 2 < bytes.length ? ALPHABET[n & 63] : "=");
    }
    return out;
}

export function fromBase64(text: string): Uint8Array {
    const clean = text.replace(/=+$/, "");
    if (/[^A-Za-z0-9+/]/.test(clean) || clean.length % 4 === 1) throw new Error("invalid base64");
    const out: number[] = [];
    let buffer = 0, bits = 0;
    for (const char of clean) {
        buffer = buffer << 6 | LOOKUP.get(char)!;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push(buffer >> bits & 0xff);
        }
    }
    return Uint8Array.from(out);
}

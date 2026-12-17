/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { test } from "node:test";

import { fromBase64, toBase64, utf8Decode, utf8Encode } from "../src/js/lib/encoding";
import { decrypt, encrypt } from "../src/js/plugins/nexcordProfiles/crypto";

const PLAIN = JSON.stringify({ settings: { plugins: { NexcordShield: { enabled: true } } }, note: "日本語と絵文字 🎉" });

// Windows 版と同じく WebCrypto で暗号化したデータ（Windows 版の encrypt と同じ手順）
async function desktopEncrypt(plain: string, passphrase: string, iterations = 310_000) {
    const salt = webcrypto.getRandomValues(new Uint8Array(16));
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const material = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    const key = await webcrypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const data = new Uint8Array(await webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain)));
    const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
    return JSON.stringify({ format: "nexcord-sync", version: 1, iterations, salt: b64(salt), iv: b64(iv), data: b64(data) });
}

async function desktopDecrypt(text: string, passphrase: string) {
    const env = JSON.parse(text);
    const buf = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
    const material = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    const key = await webcrypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: buf(env.salt), iterations: env.iterations }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    return new TextDecoder().decode(await webcrypto.subtle.decrypt({ name: "AES-GCM", iv: buf(env.iv) }, key, buf(env.data)));
}

test("Windows 版で暗号化したものを iOS 版で復号できる", async () => {
    const result = await decrypt(await desktopEncrypt(PLAIN, "パスフレーズ"), "パスフレーズ");
    assert.deepEqual(result, { ok: true, plain: PLAIN });
});

test("iOS 版で暗号化したものを Windows 版で復号できる", async () => {
    const text = await encrypt(PLAIN, "パスフレーズ");
    assert.equal(await desktopDecrypt(text, "パスフレーズ"), PLAIN);
});

test("パスフレーズ違いと壊れたデータ", async () => {
    const text = await desktopEncrypt(PLAIN, "正しい", 100_000);
    assert.deepEqual(await decrypt(text, "違う"), { ok: false, reason: "passphrase" });
    assert.deepEqual(await decrypt("not json", "x"), { ok: false, reason: "format" });
    assert.deepEqual(await decrypt(JSON.stringify({ format: "nexcord-sync", version: 1, iterations: 10, salt: "", iv: "", data: "" }), "x"), { ok: false, reason: "format" });
});

test("UTF-8 と Base64 の自前実装が標準と一致する", () => {
    for (const s of ["", "a", "ab", "abc", "日本語", "🎉x", "\u0000\u007f\u0080߿ࠀ￿"]) {
        assert.deepEqual(Buffer.from(utf8Encode(s)), Buffer.from(s, "utf8"));
        assert.equal(utf8Decode(utf8Encode(s)), s);
        const bytes = utf8Encode(s);
        assert.equal(toBase64(bytes), Buffer.from(bytes).toString("base64"));
        assert.deepEqual(Buffer.from(fromBase64(toBase64(bytes))), Buffer.from(bytes));
    }
    assert.throws(() => utf8Decode(Uint8Array.from([0xc0, 0x80])));
    assert.throws(() => fromBase64("a$=="));
});

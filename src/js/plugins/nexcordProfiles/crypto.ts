/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordProfiles/crypto.ts と同じ形式（nexcord-sync v1）。
 * PBKDF2-SHA256 で鍵を作り、AES-256-GCM で暗号化する。
 * Hermes には crypto.subtle がないので、計算は @noble/hashes と @noble/ciphers（純粋な JS）で行う。
 * 乱数だけは JS で安全に作れないため、NexcordTweak から渡してもらう（setRandomSource）。
 */

import { gcm } from "@noble/ciphers/aes.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";

import { fromBase64, toBase64, utf8Decode, utf8Encode } from "../../lib/encoding";

const FORMAT = "nexcord-sync";
const ITERATIONS = 310_000;

interface Envelope {
    format: typeof FORMAT;
    version: 1;
    iterations: number;
    salt: string;
    iv: string;
    data: string;
}

type RandomSource = (length: number) => Uint8Array;

let randomSource: RandomSource | null = null;

/** NexcordTweak の SecRandomCopyBytes を登録する */
export function setRandomSource(source: RandomSource) {
    randomSource = source;
}

function randomBytes(length: number) {
    const webCrypto = (globalThis as { crypto?: { getRandomValues?(array: Uint8Array): Uint8Array; }; }).crypto;
    if (webCrypto?.getRandomValues) return webCrypto.getRandomValues(new Uint8Array(length));
    if (randomSource) {
        const bytes = randomSource(length);
        if (bytes.length === length) return bytes;
    }
    // 安全な乱数がないまま暗号化すると、同期データを守れない。Math.random では代用しない
    throw new Error("secure random source is not available");
}

function deriveKey(passphrase: string, salt: Uint8Array, iterations: number) {
    // asyncTick を入れて、鍵を作るあいだも UI が固まらないようにする
    return pbkdf2Async(sha256, utf8Encode(passphrase), salt, { c: iterations, dkLen: 32, asyncTick: 16 });
}

export async function encrypt(plain: string, passphrase: string) {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveKey(passphrase, salt, ITERATIONS);
    const data = gcm(key, iv).encrypt(utf8Encode(plain));
    const envelope: Envelope = { format: FORMAT, version: 1, iterations: ITERATIONS, salt: toBase64(salt), iv: toBase64(iv), data: toBase64(data) };
    return JSON.stringify(envelope);
}

function isEnvelope(value: unknown): value is Envelope {
    if (typeof value !== "object" || value === null) return false;
    const { format, version, iterations, salt, iv, data } = value as Record<string, unknown>;
    return format === FORMAT && version === 1
        && typeof iterations === "number" && iterations >= 100_000 && iterations <= 5_000_000
        && typeof salt === "string" && typeof iv === "string" && typeof data === "string";
}

export type DecryptResult =
    | { ok: true; plain: string; }
    | { ok: false; reason: "format" | "passphrase"; };

export async function decrypt(text: string, passphrase: string): Promise<DecryptResult> {
    let envelope: unknown;
    try {
        envelope = JSON.parse(text);
    } catch {
        return { ok: false, reason: "format" };
    }
    if (!isEnvelope(envelope)) return { ok: false, reason: "format" };

    let salt: Uint8Array, iv: Uint8Array, data: Uint8Array;
    try {
        salt = fromBase64(envelope.salt);
        iv = fromBase64(envelope.iv);
        data = fromBase64(envelope.data);
    } catch {
        return { ok: false, reason: "format" };
    }
    if (iv.length !== 12 || data.length < 16) return { ok: false, reason: "format" };

    try {
        const key = await deriveKey(passphrase, salt, envelope.iterations);
        return { ok: true, plain: utf8Decode(gcm(key, iv).decrypt(data)) };
    } catch {
        return { ok: false, reason: "passphrase" };
    }
}

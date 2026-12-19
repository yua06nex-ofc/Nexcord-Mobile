/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * PC と同期：合言葉と、受け取る中身の決まり。
 * Windows 版 src/equicordplugins/nexcordPhoneSync.desktop（payload.ts・index.tsx の keyIdFor / revFor）と同じ決まり。
 */

import { sha256 } from "@noble/hashes/sha2.js";

import { utf8Encode } from "../../lib/encoding";

/** スマホで打ち間違えにくい文字だけ（0/O・1/I/L・U は使わない） */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export const CODE_LENGTH = 16;
export const PAYLOAD_FORMAT = "nexcord-phone-sync";
export const PORT = 47811;

/** PC から受け取る Mirei AI の設定（Windows 版と同じ名前） */
export const MIREI_KEYS = [
    "providerOrder",
    "nvidiaKey", "nvidiaModel",
    "geminiKey", "geminiModel",
    "groqKey", "groqModel",
    "openrouterKey", "openrouterModel",
    "allowDMs", "summaryCount", "translateTo"
] as const;
export type MireiKey = typeof MIREI_KEYS[number];

/** 大文字にして、空白とハイフンを除く。合言葉でなければ null */
export function normalizeCode(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const code = value.toUpperCase().replace(/[\s\-ー－]/g, "");
    if (code.length !== CODE_LENGTH) return null;
    for (const char of code) if (!CODE_ALPHABET.includes(char)) return null;
    return code;
}

export function formatCode(code: string) {
    return code.match(/.{1,4}/g)?.join("-") ?? code;
}

function hex(bytes: Uint8Array) {
    let out = "";
    for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
    return out;
}

/** PC に「この合言葉の設定をください」と頼むときの名前（合言葉そのものは送らない） */
export function keyIdFor(code: string) {
    return hex(sha256(utf8Encode(`nexcord-phone-sync:id:${code}`))).slice(0, 32);
}

/** 受け取った中身が、前に受け取ったものと同じかを確かめるための印（PC が作る印と同じ計算） */
export function revFor(code: string, payload: string) {
    return hex(sha256(utf8Encode(`nexcord-phone-sync:rev:${code}\n${payload}`))).slice(0, 16);
}

export type Received = Partial<Record<MireiKey, string | number | boolean>>;

/** 復号した中身を読む。形が違えば null */
export function parsePayload(text: string): Received | null {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return null;
    }
    if (!data || typeof data !== "object") return null;
    const { format, version, mirei } = data as Record<string, unknown>;
    if (format !== PAYLOAD_FORMAT || version !== 1 || !mirei || typeof mirei !== "object") return null;
    const out: Received = {};
    for (const key of MIREI_KEYS) {
        const value = (mirei as Record<string, unknown>)[key];
        if (typeof value === "string" && value.length <= 4096) out[key] = value;
        else if (typeof value === "boolean") out[key] = value;
        else if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    }
    return out;
}

export interface ApplyTarget {
    get(key: MireiKey): unknown;
    set(key: MireiKey, value: string | number | boolean): void;
    /** 選択肢のある項目なら、選べる値の一覧 */
    choices(key: MireiKey): readonly string[] | null;
    /** 数の項目なら、範囲 */
    range(key: MireiKey): { min?: number; max?: number; } | null;
}

/**
 * 受け取った値を Mirei AI の設定に入れる。変えた項目の名前を返す。
 * 空の文字は入れない（PC でキーを入れていないとき、iPhone で入れたキーを消さないため）
 */
export function applyReceived(received: Received, target: ApplyTarget): MireiKey[] {
    const changed: MireiKey[] = [];
    for (const key of MIREI_KEYS) {
        let value = received[key];
        if (value === undefined) continue;
        const current = target.get(key);
        if (typeof value === "string") {
            value = value.trim();
            if (!value) continue;
            const choices = target.choices(key);
            if (choices && !choices.includes(value)) continue;
        }
        if (typeof value === "number") {
            const range = target.range(key);
            if (range?.min !== undefined && value < range.min) value = range.min;
            if (range?.max !== undefined && value > range.max) value = range.max;
        }
        if (current === value) continue;
        // 型の違う値（版の違いで項目の形が変わったときなど）は入れない
        if (current !== undefined && typeof current !== typeof value) continue;
        target.set(key, value);
        changed.push(key);
    }
    return changed;
}

export const LOGIN_FORMAT = "nexcord-phone-login";
/** PC が作ってから受け取るまでに許す時間（PC は 3 分で取り下げる。時計のずれの分だけ長めにする） */
export const LOGIN_MAX_AGE_MS = 10 * 60_000;
const TOKEN_SHAPE = /^[\w-]{10,}\.[\w-]{4,}\.[\w-]{10,}$/;

/** PC から受け取ったログインを確かめる。形が違う・古すぎるものは null */
export function parseLoginPayload(plain: string, now: number): string | null {
    let data: any;
    try {
        data = JSON.parse(plain);
    } catch {
        return null;
    }
    if (!data || data.format !== LOGIN_FORMAT || data.version !== 1) return null;
    if (typeof data.token !== "string" || !TOKEN_SHAPE.test(data.token)) return null;
    if (typeof data.createdAt !== "number" || Math.abs(now - data.createdAt) > LOGIN_MAX_AGE_MS) return null;
    return data.token;
}

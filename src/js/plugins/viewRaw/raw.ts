/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/viewRaw/index.tsx（Vencord, GPL-3.0-or-later）のうち、生データを作る処理の移植。
 * 画面に関係しない処理だけをここに置く（テストしやすいように）。
 */

/** 入れ子の深さの上限（これより深いところは省く） */
const MAX_DEPTH = 16;

function isMap(value: unknown): value is Map<unknown, unknown> {
    return Object.prototype.toString.call(value) === "[object Map]";
}

function isSet(value: unknown): value is Set<unknown> {
    return Object.prototype.toString.call(value) === "[object Set]";
}

/**
 * JSON にできる形に写す（Windows 版の cloneObject と同じ役目）。
 * Discord の iOS 版のメッセージは、関数・BigInt・入れ子の輪を持つことがあり、JSON.stringify がそのままでは失敗するので、
 * それらを安全な形にする。Date や moment のように toJSON を持つものは toJSON の結果にする。
 */
export function toPlain(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
    if (value === null) return null;
    switch (typeof value) {
        case "string":
        case "boolean":
            return value;
        case "number":
            return Number.isFinite(value) ? value : String(value);
        case "bigint":
            return String(value);
        case "undefined":
        case "function":
        case "symbol":
            return undefined;
    }
    const obj = value as Record<string, unknown>;
    if (seen.has(obj)) return "[循環]";
    if (depth >= MAX_DEPTH) return "[…]";

    if (typeof obj.toJSON === "function") {
        try {
            const json = (obj.toJSON as () => unknown)();
            if (json !== obj) return toPlain(json, depth + 1, seen);
        } catch { }
    }

    seen.add(obj);
    try {
        if (Array.isArray(obj)) return obj.map(item => toPlain(item, depth + 1, seen) ?? null);
        if (isSet(obj)) return [...obj].map(item => toPlain(item, depth + 1, seen) ?? null);
        const out: Record<string, unknown> = {};
        const entries: [string, unknown][] = isMap(obj)
            ? [...obj.entries()].map(([k, v]) => [String(k), v])
            : Object.keys(obj).map(key => {
                let v: unknown;
                try { v = obj[key]; } catch { v = undefined; }
                return [key, v];
            });
        for (const [key, v] of entries) {
            const plain = toPlain(v, depth + 1, seen);
            if (plain !== undefined) out[key] = plain;
        }
        return out;
    } finally {
        // 同じものが別の場所に出てくるのは輪ではないので、抜けるときに外す
        seen.delete(obj);
    }
}

/** キーをアルファベット順に並べる（Windows 版の sortObject。sort が false ならそのまま） */
export function sortObject<T>(obj: T, sort: boolean): T {
    if (!sort) return obj;
    if (Array.isArray(obj)) return obj.map(item => sortObject(item, sort)) as T;
    if (obj !== null && typeof obj === "object") {
        return Object.fromEntries(
            Object.entries(obj as Record<string, unknown>)
                .sort(([k1], [k2]) => k1.localeCompare(k2))
                .map(([key, value]) => [key, sortObject(value, sort)])
        ) as T;
    }
    return obj;
}

function deleteProperties(obj: unknown, keys: string[]) {
    if (!obj || typeof obj !== "object") return;
    for (const key of keys) delete (obj as Record<string, unknown>)[key];
}

/** 機密のデータ（メールアドレス・電話番号など）を取り除く（Windows 版の redactUser） */
export function redactUser<T>(data: T, strip: boolean): T {
    if (strip) deleteProperties(data, ["email", "phone", "storeCountry", "personalConnectionId"]);
    return data;
}

/** メッセージを生データにする（Windows 版の cleanMessage）。元のメッセージは変えない */
export function cleanMessage(message: unknown, strip: boolean): Record<string, unknown> {
    const msg = (toPlain(message) ?? {}) as Record<string, any>;
    redactUser(msg.author, strip);
    // メッセージを記録するプラグインが足すもの
    deleteProperties(msg, ["editHistory", "deleted", "firstEditTimestamp"]);
    if (Array.isArray(msg.attachments)) msg.attachments.forEach((a: unknown) => deleteProperties(a, ["deleted"]));
    return msg;
}

/** 生データの JSON（4 文字の字下げ。Windows 版と同じ） */
export function toRawJson(data: unknown, sortKeys: boolean) {
    return JSON.stringify(sortObject(toPlain(data) ?? null, sortKeys), null, 4) ?? "null";
}

/** メッセージの生の内容（転送されたメッセージは転送元の内容。Windows 版の copyMessage と同じ） */
export function rawContentOf(message: any): string {
    const inner = message?.messageSnapshots?.[0]?.message ?? message;
    const content = inner?.content;
    return typeof content === "string" ? content : "";
}

export interface DiscordLink {
    /** サーバーの ID（DM は null） */
    guildId: string | null;
    channelId: string | null;
    messageId: string | null;
}

const ID = "(\\d{15,25})";
const LINK_RE = new RegExp(`discord(?:app)?\\.com/channels/(@me|${ID.slice(1, -1)})(?:/${ID}(?:/${ID})?)?`, "i");
const ID_PAIR_RE = new RegExp(`^${ID}[-/]${ID}$`);

/**
 * メッセージ・チャンネル・サーバーのリンクを読む。
 * 「https://discord.com/channels/サーバー/チャンネル/メッセージ」（ptb・canary・discordapp.com も）と、
 * Discord の「ID をコピー」で取れる「チャンネルの ID-メッセージの ID」の形に対応する。読めなければ null。
 */
export function parseDiscordLink(text: string): DiscordLink | null {
    const value = text.trim();
    const pair = ID_PAIR_RE.exec(value);
    if (pair) return { guildId: null, channelId: pair[1], messageId: pair[2] };
    const match = LINK_RE.exec(value);
    if (!match) return null;
    return {
        guildId: match[1] === "@me" ? null : match[1],
        channelId: match[2] ?? null,
        messageId: match[3] ?? null
    };
}

/** 長い文字を画面に出せる長さで切る（全部はコピーで渡す） */
export function clipForDisplay(text: string, max = 40000) {
    if (text.length <= max) return { text, clipped: false };
    return { text: text.slice(0, max), clipped: true };
}

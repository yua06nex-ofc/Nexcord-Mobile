/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/translate/utils.ts と native.ts（Vencord, GPL-3.0-or-later）の移植。
 * Windows 版は DeepL と Kagi をネイティブ側（Electron）から呼ぶが、iOS 版は React Native の fetch で直接呼ぶ（CORS がないため）。
 * Google 翻訳は、Windows 版の Translate のリンクには API キーが書き込まれているので使わず、
 * Windows 版の Translate+（src/equicordplugins/translatePlus/utils/translator.ts）と同じ、キーの要らない入口を使う。
 * 新しいサーバーは足していない（Google 翻訳・DeepL・Kagi だけ）。
 */

import { deeplLanguageToGoogleLanguage, labelFromEnglishName, languageLabel } from "./languages";

export interface TranslationValue {
    /** 翻訳元の言語の名前（日本語） */
    sourceLanguage: string;
    text: string;
}

export interface HttpResponse { ok: boolean; status: number; text(): Promise<string>; }
export type FetchLike = (url: string, init?: Record<string, unknown>) => Promise<HttpResponse>;

const GOOGLE_URL = "https://translate.googleapis.com/translate_a/single";
const DEEPL_FREE_URL = "https://api-free.deepl.com/v2/translate";
const DEEPL_PRO_URL = "https://api.deepl.com/v2/translate";
const KAGI_URL = "https://translate.kagi.com/api/translate";

const TIMEOUT_MS = 20_000;
/** リンクに入れる文の長さ（エンコードしたあと）の上限。長い文は分けて訳す */
const MAX_ENCODED = 6000;
const MAX_RESPONSE_CHARS = 1024 * 1024;

const defaultFetch: FetchLike = (url, init) => (fetch as unknown as FetchLike)(url, init);

/** 時間切れで止める fetch */
async function fetchWithTimeout(fetchImpl: FetchLike, url: string, init: Record<string, unknown> = {}) {
    const controller = typeof AbortController === "function" ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : undefined;
    try {
        return await fetchImpl(url, controller ? { ...init, signal: controller.signal } : init);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function readBody(res: HttpResponse) {
    const body = await res.text();
    if (body.length > MAX_RESPONSE_CHARS) throw new Error("返事が大きすぎます");
    return body;
}

function networkError(service: string, err: unknown) {
    const name = err instanceof Error ? err.name : "";
    return new Error(name === "AbortError" ? `${service}の返事が来ませんでした（時間切れ）` : `${service}につながりませんでした`);
}

// ---- Google 翻訳 ----

export function googleUrl(text: string, from: string, to: string) {
    const enc = encodeURIComponent;
    return `${GOOGLE_URL}?client=gtx&sl=${enc(from || "auto")}&tl=${enc(to)}&dt=t&dj=1&source=input&q=${enc(text)}`;
}

/** Google 翻訳の返事（dj=1 の形）を読む */
export function parseGoogle(body: string): { source: string; text: string; } {
    const json = JSON.parse(body);
    const sentences = Array.isArray(json?.sentences) ? json.sentences : [];
    const text = sentences.map((s: any) => typeof s?.trans === "string" ? s.trans : "").join("");
    if (!text) throw new Error("Google 翻訳の結果が空でした");
    return { source: typeof json?.src === "string" ? json.src : "", text };
}

export interface Piece { text: string; /** 前のかたまりとのつなぎ（改行か、なし） */ joiner: string; }

function encodedLength(text: string) {
    return encodeURIComponent(text).length;
}

/** 長すぎる 1 行を、文の切れ目で、それでも長ければ文字の数で分ける */
function splitLongLine(line: string, max: number): string[] {
    const out: string[] = [];
    let current = "";
    const push = () => { if (current) out.push(current); current = ""; };
    for (const sentence of line.split(/(?<=[。．.!?！？])/)) {
        if (encodedLength(current + sentence) <= max) {
            current += sentence;
            continue;
        }
        push();
        if (encodedLength(sentence) <= max) {
            current = sentence;
            continue;
        }
        for (const ch of Array.from(sentence)) {
            if (encodedLength(current + ch) > max) push();
            current += ch;
        }
    }
    push();
    return out;
}

/** 文をリンクに入る長さのかたまりに分ける（なるべく改行のところで） */
export function splitForUrl(text: string, max = MAX_ENCODED): Piece[] {
    if (encodedLength(text) <= max) return [{ text, joiner: "" }];
    const pieces: Piece[] = [];
    let joiner = "";
    let current: string | null = null;
    const flush = () => {
        if (current === null) return;
        pieces.push({ text: current, joiner });
        joiner = "\n";
        current = null;
    };
    for (const line of text.split("\n")) {
        if (current !== null && encodedLength(current + "\n" + line) <= max) {
            current += "\n" + line;
            continue;
        }
        flush();
        if (encodedLength(line) <= max) {
            current = line;
            continue;
        }
        splitLongLine(line, max).forEach((part, i) => pieces.push({ text: part, joiner: i === 0 ? joiner : "" }));
        joiner = "\n";
    }
    flush();
    return pieces;
}

/** ループの中で let を後から入れる形にしないため、取得とエラーの言い換えをここでする（api/patcher.ts を参照） */
async function fetchGoogle(fetchImpl: FetchLike, url: string): Promise<HttpResponse> {
    try {
        return await fetchWithTimeout(fetchImpl, url);
    } catch (err) {
        throw networkError("Google 翻訳", err);
    }
}

export async function googleTranslate(text: string, from: string, to: string, fetchImpl: FetchLike = defaultFetch): Promise<TranslationValue> {
    let source = "";
    let result = "";
    for (const piece of splitForUrl(text)) {
        if (!piece.text.trim()) {
            result += piece.joiner + piece.text;
            continue;
        }
        const res = await fetchGoogle(fetchImpl, googleUrl(piece.text, from, to));
        if (!res.ok) throw new Error(`Google 翻訳で翻訳できませんでした（${res.status}）`);
        const parsed = parseGoogle(await readBody(res));
        if (!source) source = parsed.source;
        result += piece.joiner + parsed.text;
    }
    return { sourceLanguage: languageLabel(source || from, "google"), text: result };
}

// ---- DeepL ----

export type DeeplResult = { kind: "ok"; value: TranslationValue; } | { kind: "quota"; };

/** DeepL に送る中身（Windows 版と同じ形。翻訳元が「自動」なら source_lang は送らない） */
export function deeplPayload(text: string, from: string, to: string) {
    const payload: Record<string, unknown> = { text: [text], target_lang: to };
    if (from) payload.source_lang = from.split("-")[0];
    return JSON.stringify(payload);
}

export function parseDeepl(body: string): TranslationValue {
    const json = JSON.parse(body);
    const first = json?.translations?.[0];
    if (typeof first?.text !== "string") throw new Error("DeepL の結果が読めませんでした");
    const src = typeof first.detected_source_language === "string" ? first.detected_source_language : "";
    return { sourceLanguage: src ? languageLabel(src.toLowerCase(), "deepl") : "", text: first.text };
}

/** API キーやトークンとして送ってよい形か（改行などを含まない） */
export function isSafeSecret(value: string) {
    return value.length > 0 && value.length <= 512 && !/[\r\n\0]/.test(value);
}

export async function deeplTranslate(text: string, from: string, to: string, apiKey: string, pro: boolean, fetchImpl: FetchLike = defaultFetch): Promise<DeeplResult> {
    if (!isSafeSecret(apiKey)) throw new Error("DeepL の API キーの形が違います");
    let res: HttpResponse;
    try {
        res = await fetchWithTimeout(fetchImpl, pro ? DEEPL_PRO_URL : DEEPL_FREE_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `DeepL-Auth-Key ${apiKey}` },
            body: deeplPayload(text, from, to)
        });
    } catch (err) {
        throw networkError("DeepL", err);
    }
    switch (res.status) {
        case 200:
            return { kind: "ok", value: parseDeepl(await readBody(res)) };
        case 403:
            throw new Error("DeepL の API キーか、Free と Pro の選び方が違います");
        case 456:
            return { kind: "quota" };
        default:
            throw new Error(`DeepL で翻訳できませんでした（${res.status}）`);
    }
}

/** DeepL の言語で、Google 翻訳で訳す（DeepL が使えないとき。Windows 版の fallbackToGoogle） */
export function fallbackToGoogle(text: string, from: string, to: string, fetchImpl: FetchLike = defaultFetch) {
    return googleTranslate(text, deeplLanguageToGoogleLanguage(from), deeplLanguageToGoogleLanguage(to), fetchImpl);
}

// ---- Kagi Translate ----

export function parseKagi(body: string): TranslationValue {
    const json = JSON.parse(body);
    if (typeof json?.translation !== "string") throw new Error("Kagi の結果が読めませんでした");
    const label = json?.detected_language?.label;
    return { sourceLanguage: typeof label === "string" ? labelFromEnglishName(label, "kagi") : "", text: json.translation };
}

export async function kagiTranslate(text: string, from: string, to: string, token: string, fetchImpl: FetchLike = defaultFetch): Promise<TranslationValue> {
    if (!isSafeSecret(token)) throw new Error("Kagi のセッショントークンが入っていないか、形が違います");
    let res: HttpResponse;
    try {
        res = await fetchWithTimeout(fetchImpl, KAGI_URL, {
            method: "POST",
            // iPhone の保存されたクッキーで上書きされないように、クッキーは自分で付ける
            credentials: "omit",
            headers: { "Content-Type": "application/json", "Cookie": `kagi_session=${token}` },
            body: JSON.stringify({ text, from, to, model: "standard" })
        });
    } catch (err) {
        throw networkError("Kagi", err);
    }
    if (res.status === 401) throw new Error("Kagi のセッショントークンが使えないか、期限が切れています");
    if (res.status !== 200) throw new Error(`Kagi で翻訳できませんでした（${res.status}）`);
    return parseKagi(await readBody(res));
}

/** メッセージの訳す文（Windows 版の getMessageContent：本文、転送元の本文、AutoMod の通知の順） */
export function messageContentOf(message: any): string {
    const content = message?.content
        || message?.messageSnapshots?.[0]?.message?.content
        || (Array.isArray(message?.embeds) ? message.embeds.find((e: any) => e?.type === "auto_moderation_message") : undefined)?.rawDescription
        || "";
    return typeof content === "string" ? content : "";
}

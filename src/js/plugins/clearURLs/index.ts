/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/clearURLs（Vencord, GPL-3.0-or-later, by adryd, thororen）の移植。
 * 規則は Windows 版と同じく ClearURLs の公開データ（GitHub）から読む。送信と編集の両方で働く。
 * React Native の URL は searchParams などが使えないため、クエリの分解は自前で行う
 * （そのため、残すパラメーターの書き方は元のまま変えない）。
 * 規則を読めなかったときは、次に送るときに少し間をあけて読み直す。
 */

import { addPreEditListener, addPreSendListener, type MessageObject } from "../../api/messageEvents";
import { definePlugin } from "../../api/plugins";
import { log } from "../../logger";

const RULES_URL = "https://raw.githubusercontent.com/ClearURLs/Rules/master/data.min.json";
/** 規則を読めなかったとき、次に読み直すまでの間 */
const RETRY_MS = 60_000;

interface Provider {
    urlPattern: string;
    completeProvider?: boolean;
    rules?: string[];
    rawRules?: string[];
    referralMarketing?: string[];
    exceptions?: string[];
    redirections?: string[];
    forceRedirection?: boolean;
}

export interface RuleSet {
    name?: string;
    urlPattern: RegExp;
    rules?: RegExp[];
    rawRules?: RegExp[];
    exceptions?: RegExp[];
}

/** 診断に出す様子 */
export const clearUrlsState = { status: "止まっている", rules: 0, cleaned: 0, lastError: "" };

let rules: RuleSet[] = [];

function compile(list: unknown) {
    const out: RegExp[] = [];
    if (!Array.isArray(list)) return out;
    for (const source of list) {
        if (typeof source !== "string") continue;
        try { out.push(new RegExp(source, "i")); } catch { }
    }
    return out;
}

/** ClearURLs のデータ（providers）を正規表現の規則にする。読めない規則は飛ばす */
export function buildRules(providers: Record<string, Provider>): RuleSet[] {
    const out: RuleSet[] = [];
    if (!providers || typeof providers !== "object") return out;
    for (const [name, provider] of Object.entries(providers)) {
        if (!provider || typeof provider.urlPattern !== "string") continue;
        try {
            out.push({
                name,
                urlPattern: new RegExp(provider.urlPattern, "i"),
                rules: compile(provider.rules),
                rawRules: compile(provider.rawRules),
                exceptions: compile(provider.exceptions)
            });
        } catch { }
    }
    return out;
}

/** URL を本体・クエリ・# 以降に分ける */
function split(url: string) {
    const hashAt = url.indexOf("#");
    const hash = hashAt === -1 ? "" : url.slice(hashAt);
    const rest = hashAt === -1 ? url : url.slice(0, hashAt);
    const queryAt = rest.indexOf("?");
    return queryAt === -1
        ? { base: rest, query: "", hash }
        : { base: rest.slice(0, queryAt), query: rest.slice(queryAt + 1), hash };
}

function paramName(pair: string) {
    const name = pair.split("=")[0];
    try { return decodeURIComponent(name.replace(/\+/g, " ")); } catch { return name; }
}

/** 1 つの URL から追跡用のパラメーターを取り除く（Windows 版の replacer と同じ順で規則を当てる） */
export function cleanUrl(url: string, ruleSets: RuleSet[] = rules) {
    // パラメーターがなければ何もしない（Windows 版と同じ）
    if (!split(url).query.split("&").some(Boolean)) return url;
    let current = url;
    for (const { urlPattern, exceptions, rawRules, rules: paramRules } of ruleSets) {
        if (!urlPattern.test(current) || exceptions?.some(ex => ex.test(current))) continue;
        if (paramRules?.length) {
            const { base, query, hash } = split(current);
            const kept = query.split("&").filter(pair => pair && !paramRules.some(rule => rule.test(paramName(pair))));
            current = base + (kept.length ? "?" + kept.join("&") : "") + hash;
        }
        for (const raw of rawRules ?? []) current = current.replace(raw, "");
    }
    return current;
}

/** メッセージの中のリンクを掃除する。変わったら true */
export function cleanMessage(msg: MessageObject, ruleSets: RuleSet[] = rules) {
    if (typeof msg.content !== "string" || !/https?:\/\//.test(msg.content)) return false;
    const before = msg.content;
    msg.content = before.replace(/(https?:\/\/[^\s<]+[^<.,:;"'>)|\]\s])/g, match => {
        try {
            return cleanUrl(match, ruleSets);
        } catch {
            return match;
        }
    });
    return msg.content !== before;
}

// 読み込みの世代。止めたあとに届いた古い読み込みの結果を捨てるため
let generation = 0;
let loading = false;
let lastAttempt = 0;

function loadRules() {
    const mine = generation;
    loading = true;
    lastAttempt = Date.now();
    clearUrlsState.status = "規則を読み込んでいます";
    fetch(RULES_URL)
        .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
        })
        .then((data: any) => {
            if (mine !== generation) return;
            const providers = data?.providers;
            if (!providers || typeof providers !== "object") throw new Error("規則の形が違います");
            rules = buildRules(providers);
            clearUrlsState.rules = rules.length;
            clearUrlsState.lastError = "";
            clearUrlsState.status = rules.length ? "動いている" : "規則が 0 件です";
            log("info", `ClearURLs: 規則を ${rules.length} 件読み込みました`);
        })
        .catch(err => {
            if (mine !== generation) return;
            clearUrlsState.status = "規則を読み込めず（次の送信で読み直します）";
            clearUrlsState.lastError = String(err?.message ?? err);
            log("warn", "ClearURLs: 規則を読み込めませんでした", err);
        })
        .then(() => {
            if (mine === generation) loading = false;
        });
}

/** 規則がまだなければ、間をあけて読み直す */
function ensureRules() {
    if (rules.length || loading || Date.now() - lastAttempt < RETRY_MS) return;
    loadRules();
}

function onMessage(msg: MessageObject) {
    ensureRules();
    if (cleanMessage(msg)) clearUrlsState.cleaned++;
}

const offs: (() => void)[] = [];

export default definePlugin({
    name: "ClearURLs",
    description: "送信した URL から追跡要素を自動的に削除します",
    note: "送信と編集の両方で働きます。規則は Windows 版と同じ ClearURLs の公開データを、オンにしたときに読み込みます",
    start() {
        generation++;
        rules = [];
        clearUrlsState.rules = 0;
        loadRules();
        offs.push(addPreSendListener((_, msg) => { onMessage(msg); }));
        offs.push(addPreEditListener((_c, _m, msg) => { onMessage(msg); }));
    },
    stop() {
        generation++;
        loading = false;
        lastAttempt = 0;
        offs.splice(0).forEach(off => off());
        rules = [];
        clearUrlsState.rules = 0;
        clearUrlsState.status = "止まっている";
    }
});

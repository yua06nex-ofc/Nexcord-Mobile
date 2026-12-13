/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/clearURLs（Vencord, GPL-3.0-or-later, by adryd, thororen）の移植。
 * 規則は同じく ClearURLs の公開データ（GitHub）から読む。
 * React Native の URL は searchParams などが使えないため、クエリの分解は自前で行う。
 */

import { addPreEditListener, addPreSendListener, type MessageObject } from "../../api/messageEvents";
import { definePlugin } from "../../api/plugins";
import { log } from "../../logger";

const RULES_URL = "https://raw.githubusercontent.com/ClearURLs/Rules/master/data.min.json";

interface Provider {
    urlPattern: string;
    rules?: string[];
    rawRules?: string[];
    exceptions?: string[];
}

export interface RuleSet {
    urlPattern: RegExp;
    rules?: RegExp[];
    rawRules?: RegExp[];
    exceptions?: RegExp[];
}

let rules: RuleSet[] = [];

function compile(list: string[] | undefined) {
    const out: RegExp[] = [];
    for (const source of list ?? []) {
        try { out.push(new RegExp(source, "i")); } catch { }
    }
    return out;
}

export function buildRules(providers: Record<string, Provider>): RuleSet[] {
    const out: RuleSet[] = [];
    for (const provider of Object.values(providers)) {
        try {
            out.push({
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

export function cleanUrl(url: string, ruleSets: RuleSet[] = rules) {
    if (!split(url).query) return url;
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

export function cleanMessage(msg: MessageObject, ruleSets: RuleSet[] = rules) {
    if (!/https?:\/\//.test(msg.content)) return;
    msg.content = msg.content.replace(/(https?:\/\/[^\s<]+[^<.,:;"'>)|\]\s])/g, match => cleanUrl(match, ruleSets));
}

const offs: (() => void)[] = [];

export default definePlugin({
    name: "ClearURLs",
    description: "送信するリンクから追跡用のパラメーターを取り除きます",
    start() {
        fetch(RULES_URL)
            .then(res => res.json())
            .then((data: any) => {
                rules = buildRules(data.providers ?? {});
                log("info", `ClearURLs: 規則を ${rules.length} 件読み込みました`);
            })
            .catch(err => log("warn", "ClearURLs: 規則を読み込めませんでした", err));
        offs.push(addPreSendListener((_, msg) => cleanMessage(msg)));
        offs.push(addPreEditListener((_c, _m, msg) => cleanMessage(msg)));
    },
    stop() {
        offs.splice(0).forEach(off => off());
        rules = [];
    }
});

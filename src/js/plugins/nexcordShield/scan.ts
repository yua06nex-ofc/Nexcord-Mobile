/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordShield/scan.ts の移植。
 * 判定（公式ドメイン・似せたドメイン・ギフト・国際化ドメイン・IP アドレス）は同じ。
 * React Native の URL が使えないため、ホスト名の取り出しだけ lib/url.ts に置き換えた。
 * Windows 版の new URL と同じ結果になるように、次のことをしてからホスト名を取り出す：
 *   ・\ を / として扱う（https://偽物\@discord.com のような書き方で、本物のホストを見落とさないため）
 *   ・全角の英数字などを半角にそろえる（URL の国際化ドメインの変換と同じ。ｄｉｓｃｏｒｄ.com は discord.com）
 * IP アドレスは、Windows 版の IPv4 に加えて [IPv6] も IP として警告する。
 */

import { hostOf, isIpHost } from "../../lib/url";

export type ThreatReason = "lookalike" | "gift" | "punycode" | "ip";

export interface Threat {
    host: string;
    reason: ThreatReason;
}

const OFFICIAL = [
    "discord.com", "discord.gg", "discord.gift", "discord.new", "discord.media", "discord.dev", "discord.co",
    "discordapp.com", "discordapp.net", "discordstatus.com", "dis.gd", "discord.design", "discord.store",
    "steamcommunity.com", "steampowered.com", "steamstatic.com", "steamgames.com"
];

const BRANDS = ["discord", "discordapp", "steamcommunity", "steampowered"];
const BAIT = /nitro|gift|free|promo|airdrop|claim|giveaway|verify|login|auth|reward|drop/;
const GIFT_TEXT = /nitro|gift|free|giveaway|ニトロ|ギフト|無料|プレゼント|配布/i;
const URL_RE = /https?:\/\/[^\s<>"'`)\]]+/gi;
const SECOND_LEVEL = new Set(["co", "com", "net", "org", "ac", "ne", "or", "go", "gov", "edu"]);
const NON_ASCII = /[^\x00-\x7f]/;

export const TOKEN_RE = /\b[MNO][\w-]{23,27}\.[\w-]{6}\.[\w-]{27,40}\b|\bmfa\.[\w-]{80,95}\b/;

/** 警告の理由の文（Windows 版の shield.reason.* と同じ） */
export function reasonText(reason: ThreatReason) {
    switch (reason) {
        case "lookalike": return "Discord や有名サービスに似せた偽ドメインの可能性があります";
        case "gift": return "偽の Nitro ギフトの可能性があります";
        case "punycode": return "見た目をごまかした国際化ドメインです";
        case "ip": return "ドメインではなく IP アドレスを直接指しています";
    }
}

/** 警告の見出し（shield.warning.title） */
export const WARNING_TITLE = "Nexcord Shield: 危険なリンクの可能性があります";

/** 警告の行（shield.warning.item：「ホスト: 理由」） */
export function threatLines(threats: Threat[]) {
    return threats.map(({ host, reason }) => `${host}: ${reasonText(reason)}`).join("\n");
}

/** URL の書き方の違いをならしてから、ホスト名を取り出す（Windows 版の new URL(...).hostname に近づける） */
export function hostForScan(raw: string) {
    const host = hostOf(raw.replace(/\\/g, "/"));
    if (!host) return null;
    let plain = host;
    try {
        // 全角の英数字や合字などを普通の文字にそろえる（国際化ドメインの変換の一部と同じ）
        if (NON_ASCII.test(host)) plain = host.normalize("NFKC").toLowerCase().replace(/[。．｡]/g, ".");
    } catch { }
    return plain;
}

function isOfficial(host: string) {
    return OFFICIAL.some(domain => host === domain || host.endsWith(`.${domain}`));
}

function registrableLabel(host: string) {
    const labels = host.split(".");
    if (labels.length < 2) return host;
    const tld = labels[labels.length - 1];
    const sld = labels[labels.length - 2];
    if (tld.length === 2 && SECOND_LEVEL.has(sld) && labels.length >= 3) return labels[labels.length - 3];
    return sld;
}

function normalize(label: string) {
    return label
        .replace(/[-_]/g, "")
        .replace(/rn/g, "m")
        .replace(/vv/g, "w")
        .replace(/0/g, "o")
        .replace(/[1!|]/g, "l")
        .replace(/3/g, "e")
        .replace(/4/g, "a")
        .replace(/5/g, "s")
        .replace(/7/g, "t");
}

function distance(a: string, b: string) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const current = [i];
        for (let j = 1; j <= b.length; j++) {
            current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        previous = current;
    }
    return previous[b.length];
}

function looksLikeBrand(label: string) {
    const plain = normalize(label);
    return BRANDS.some(brand => {
        if (plain === brand) return true;
        if (distance(plain, brand) <= 2) return true;
        const near = plain.includes(brand) || plain.replace(/l/g, "i").includes(brand);
        return near && BAIT.test(plain);
    });
}

export function extractUrls(text: string) {
    return text.match(URL_RE) ?? [];
}

export function scanText(text: string): Threat[] {
    if (!text.includes("http")) return [];

    const threats: Threat[] = [];
    const seen = new Set<string>();
    const giftText = GIFT_TEXT.test(text);

    for (const raw of extractUrls(text)) {
        const parsed = hostForScan(raw);
        if (!parsed) continue;
        const host = parsed.replace(/^www\./, "").replace(/\.$/, "");
        if (seen.has(host) || isOfficial(host)) continue;
        seen.add(host);

        if (isIpHost(host)) threats.push({ host, reason: "ip" });
        // Windows 版では URL が国際化ドメインを xn-- に変換してから判定している。ここでは非 ASCII 文字をそのまま同じ扱いにする
        else if (NON_ASCII.test(host) || host.split(".").some(label => label.startsWith("xn--"))) threats.push({ host, reason: "punycode" });
        else if (looksLikeBrand(registrableLabel(host))) threats.push({ host, reason: "lookalike" });
        else if (giftText && BAIT.test(registrableLabel(host))) threats.push({ host, reason: "gift" });
    }

    return threats;
}

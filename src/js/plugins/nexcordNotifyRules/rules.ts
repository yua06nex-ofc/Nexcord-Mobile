/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordNotifyRules/index.tsx の判定部分の移植。
 * ルールの保存形式は Windows 版と同じなので、Profiles の同期でそのまま行き来できる。
 */

export interface Rule {
    id: string;
    name: string;
    enabled: boolean;
    keywords: string;
    users: string;
    places: string;
    priority: boolean;
}

export interface QuietHours {
    quietHours: boolean;
    quietStart: string;
    quietEnd: string;
}

export interface IncomingMessage {
    content: string;
    authorId: string;
    channelId: string;
    guildId?: string;
}

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function splitList(value: string) {
    return value.split(/[,、\n]/).map(entry => entry.trim()).filter(Boolean);
}

function minutes(value: string) {
    const [hours, mins] = value.split(":").map(Number);
    return hours * 60 + mins;
}

export function isQuietAt(settings: QuietHours, now: Date) {
    const { quietHours, quietStart, quietEnd } = settings;
    if (!quietHours || !TIME_RE.test(quietStart) || !TIME_RE.test(quietEnd)) return false;
    const current = now.getHours() * 60 + now.getMinutes();
    const start = minutes(quietStart), end = minutes(quietEnd);
    return start <= end ? current >= start && current < end : current >= start || current < end;
}

export function matchRule(rule: Rule, message: IncomingMessage) {
    if (!rule.enabled) return false;
    const keywords = splitList(rule.keywords).map(word => word.toLowerCase());
    const users = splitList(rule.users);
    const places = splitList(rule.places);
    if (!keywords.length && !users.length && !places.length) return false;
    if (users.length && !users.includes(message.authorId)) return false;
    if (places.length && !places.includes(message.channelId) && !(message.guildId && places.includes(message.guildId))) return false;
    if (keywords.length) {
        const text = message.content.toLowerCase();
        if (!keywords.some(word => text.includes(word))) return false;
    }
    return true;
}

/** 当てはまる最初のルール。おやすみ時間中は優先ルールだけを見る */
export function findRule(rules: Rule[], message: IncomingMessage, quiet: boolean) {
    return rules.find(rule => (!quiet || rule.priority) && matchRule(rule, message));
}

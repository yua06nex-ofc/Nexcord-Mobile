/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/keywordNotify（Equicord, GPL-3.0-or-later）の当てはめの処理。
 * 画面や Discord の中身に頼らない部分だけをここに分けた（テストのため）。
 */

export enum ListType {
    BlackList = "BlackList",
    Whitelist = "Whitelist"
}

/** キーワードの 1 項目（保存の形は Windows 版と同じ） */
export interface KeywordEntry {
    regex: string;
    /** 古い形。読み込むときに whitelist / blacklist へ移す */
    listIds?: string[];
    listType?: ListType;
    ignoreCase: boolean;
    ignoreBots?: boolean;
    whitelist: string[];
    blacklist: string[];
    listPriority: ListType;
}

/** 当てはめに使うメッセージの形（Discord の生のメッセージの一部） */
export interface MessageLike {
    content?: string;
    channel_id: string;
    author: { id: string; bot?: boolean; };
    embeds?: { title?: string; description?: string; fields?: { name?: string; value?: string; }[] | null; }[];
}

/** 正規表現が壊れていても落ちないように当てはめる（Windows 版の safeMatchesRegex） */
export function safeMatchesRegex(str: unknown, regex: string, flags: string) {
    if (typeof str !== "string") return false;
    try {
        return new RegExp(regex, flags).test(str);
    } catch {
        return false;
    }
}

/** 正規表現として読めるか。読めなければその理由 */
export function regexError(regex: string): string | null {
    if (!regex) return null;
    try {
        new RegExp(regex);
        return null;
    } catch (err) {
        return err instanceof Error ? err.message : String(err);
    }
}

const clean = (ids: unknown) => Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];

/** 新しい項目（Windows 版の addKeywordEntry と同じ初期値） */
export function newEntry(): KeywordEntry {
    return { regex: "", ignoreCase: false, ignoreBots: true, whitelist: [], blacklist: [], listPriority: ListType.BlackList };
}

/**
 * 保存されていた項目を、いまの形にそろえる（Windows 版の start と同じ移しかえ）。
 * 壊れた項目は捨てる。
 */
export function normalizeEntries(raw: unknown, defaultIgnoreBots: boolean): KeywordEntry[] {
    if (!Array.isArray(raw)) return [];
    const out: KeywordEntry[] = [];
    for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const e = item as Partial<KeywordEntry>;
        const entry: KeywordEntry = {
            regex: typeof e.regex === "string" ? e.regex : "",
            ignoreCase: e.ignoreCase === true,
            ignoreBots: typeof e.ignoreBots === "boolean" ? e.ignoreBots : defaultIgnoreBots,
            whitelist: clean(e.whitelist),
            blacklist: clean(e.blacklist),
            listPriority: e.listPriority === ListType.Whitelist ? ListType.Whitelist : ListType.BlackList
        };
        if (e.listType != null && e.listIds != null) {
            if (e.listType === ListType.Whitelist) entry.whitelist = clean(e.listIds);
            else entry.blacklist = clean(e.listIds);
        }
        out.push(entry);
    }
    return out;
}

/** 1 つの項目に当てはまるか（Windows 版の applyKeywordEntries の中身と同じ順で調べる） */
export function matchesEntry(entry: KeywordEntry, m: MessageLike, guildId?: string | null): boolean {
    if (!entry.regex) return false;
    // 空の ID は数えない（Windows 版は「ID を追加」で空の欄が入ると、許可リストがすべてを止めてしまう）
    const whitelist = entry.whitelist.map(id => id.trim()).filter(Boolean);
    const blacklist = entry.blacklist.map(id => id.trim()).filter(Boolean);
    const inList = (ids: string[]) => ids.some(id => id === m.channel_id || id === m.author.id) || (!!guildId && ids.includes(guildId));

    const isInWhitelist = inList(whitelist);
    const isInBlacklist = inList(blacklist);
    const isWhitelistPrioritized = entry.listPriority === ListType.Whitelist;

    if (isInWhitelist && isInBlacklist) {
        if (!isWhitelistPrioritized) return false;
    } else {
        if (whitelist.length && !isInWhitelist) return false;
        if (isInBlacklist) return false;
    }

    if (m.author.bot && entry.ignoreBots && (!whitelist.length || !whitelist.includes(m.author.id))) return false;

    const flags = entry.ignoreCase ? "i" : "";
    if (safeMatchesRegex(m.content, entry.regex, flags)) return true;
    for (const embed of m.embeds ?? []) {
        if (!embed) continue;
        if (safeMatchesRegex(embed.description, entry.regex, flags) || safeMatchesRegex(embed.title, entry.regex, flags)) return true;
        for (const field of embed.fields ?? []) {
            if (field && (safeMatchesRegex(field.value, entry.regex, flags) || safeMatchesRegex(field.name, entry.regex, flags))) return true;
        }
    }
    return false;
}

/** 当てはまった最初の項目（なければ undefined） */
export function findMatchingEntry(entries: KeywordEntry[], m: MessageLike, guildId?: string | null) {
    return entries.find(entry => matchesEntry(entry, m, guildId));
}

/**
 * 本文の中で、最初に当てはまった部分の前・当てはまった部分・後ろに分ける（Windows 版の highlightKeywords）。
 * 当てはまらなければ [本文, "", ""]。
 */
export function splitHighlight(str: string, entries: KeywordEntry[]): [string, string, string] {
    let first: string | undefined;
    for (const entry of entries) {
        if (!entry.regex) continue;
        try {
            const found = str.match(new RegExp(entry.regex, "g" + (entry.ignoreCase ? "i" : "")));
            const hit = found?.find(Boolean);
            if (hit) {
                first = hit;
                break;
            }
        } catch {
            // 読めない正規表現は飛ばす
        }
    }
    if (!first) return [str, "", ""];
    const idx = str.indexOf(first);
    return [str.slice(0, idx), first, str.slice(idx + first.length)];
}

/** 一覧に残すメッセージ（保存するので、必要なものだけにした形） */
export interface LoggedMessage {
    id: string;
    channelId: string;
    guildId?: string;
    content: string;
    authorId: string;
    authorName: string;
    avatar?: string;
    /** ISO 形式の送った日時 */
    timestamp: string;
}

/** 保存しておく本文の長さの上限 */
export const MAX_CONTENT = 500;

/** 一覧に足す。同じメッセージは足さず、新しい順に並べて max 件までにする（Windows 版の addToLog） */
export function addToLog(log: LoggedMessage[], message: LoggedMessage, max: number): LoggedMessage[] {
    if (log.some(e => e.id === message.id)) return log;
    const time = (e: LoggedMessage) => Date.parse(e.timestamp) || 0;
    const next = [...log, message].sort((a, b) => time(b) - time(a));
    return next.slice(0, Math.max(1, Math.floor(max) || 1));
}

/** 一覧に出す日時。今日なら時刻だけ */
export function formatLogTime(timestamp: string, now: Date): string {
    const t = new Date(timestamp);
    if (Number.isNaN(t.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    const time = `${pad(t.getHours())}:${pad(t.getMinutes())}`;
    const sameDay = t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth() && t.getDate() === now.getDate();
    if (sameDay) return time;
    if (t.getFullYear() === now.getFullYear()) return `${t.getMonth() + 1}/${t.getDate()} ${time}`;
    return `${t.getFullYear()}/${t.getMonth() + 1}/${t.getDate()} ${time}`;
}

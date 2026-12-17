/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/showMeYourName（Vencord, GPL-3.0-or-later）の、名前の書式の処理。
 * Discord に頼らない部分だけをここに分けた（テストできるように）。
 */

export type NameKey = "custom" | "friend" | "nick" | "display" | "user";
export const NAME_KEYS: readonly NameKey[] = ["custom", "friend", "nick", "display", "user"];

export interface TemplateItem {
    prefix: string;
    suffix: string;
    /** 使う名前の候補（前から順に、あるものを使う） */
    names: string[];
}

const TEMPLATE_RE = /\{(?:custom|friend|nick|display|user)(?:,\s*(?:custom|friend|nick|display|user))*\}/i;

// 前後の飾りは記号だけ。Hermes が Unicode の性質（\p{…}）を読めないときは、文字と数字以外にする
let SYMBOL_RE: RegExp;
try {
    SYMBOL_RE = new RegExp("^[\\p{S}\\p{P}]{1,3}$", "u");
} catch {
    SYMBOL_RE = /^[^\s0-9A-Za-z぀-ヿ㐀-鿿]{1,3}$/;
}

/**
 * 書式を、名前ごとのかたまりに分ける。空白で区切るが、カンマの後の空白では区切らない
 * （「{custom, friend}」をひとかたまりにするため）。
 */
export function splitTemplate(template: string): string[] {
    const items: string[] = [];
    for (const piece of template.trim().split(/\s+/)) {
        if (!piece) continue;
        const last = items.length - 1;
        if (last >= 0 && /,$/.test(items[last])) items[last] += " " + piece;
        else items.push(piece);
    }
    return items;
}

/** 「(@{user})」のようなかたまりを、前の飾り・後ろの飾り・名前の候補に分ける */
export function parseTemplateItem(entry: string): TemplateItem {
    const match = TEMPLATE_RE.exec(entry);
    if (!match) return { prefix: entry.trim(), suffix: "", names: [] };
    return {
        prefix: entry.slice(0, match.index).trim(),
        suffix: entry.slice(match.index + match[0].length).trim(),
        names: match[0].slice(1, -1).split(/,\s*/).map(name => name.trim()).filter(Boolean)
    };
}

/** 書式が正しいか（かたまりは 4 つまで、飾りは記号 3 文字まで、候補は 5 つまで） */
export function isValidTemplate(value: string): boolean {
    const items = splitTemplate(value);
    if (!items.length || items.length > 4) return false;
    return items.every(item => {
        const { prefix, suffix, names } = parseTemplateItem(item);
        return prefix.length <= 3
            && suffix.length <= 3
            && (!prefix || SYMBOL_RE.test(prefix))
            && (!suffix || SYMBOL_RE.test(suffix))
            && names.length > 0
            && names.length <= 5
            && names.every(name => (NAME_KEYS as readonly string[]).includes(name));
    });
}

export interface AuthorInfo {
    username?: string | null;
    globalName?: string | null;
    /** サーバーのニックネーム */
    nick?: string | null;
    bot?: boolean;
    discriminator?: string | null;
}

export interface NameOptions {
    /** 配信モード中か */
    streamerMode: boolean;
    /** 配信モードで、ユーザー名以外もすべて短くする */
    truncateAll: boolean;
    /** ボットのユーザー名に識別子（#0000）を付ける */
    discriminators: boolean;
    /** サーバーの中か（DM なら false） */
    inGuild: boolean;
    friendOnlyInDms: boolean;
    customOnlyInDms: boolean;
}

export type Names = Record<NameKey, string | null>;

/** 配信モードで名前を短くする（最初の 1 文字と「...」） */
export function truncate(name: string) {
    return (Array.from(name)[0] ?? "") + "...";
}

/** 使える名前を集める（Windows 版の getProcessedNames と同じ決まり） */
export function processNames(author: AuthorInfo, friendName: string | null | undefined, customName: string | null | undefined, options: NameOptions): Names {
    const rawUsername = author.username || null;
    let globalName = author.globalName || null;
    let discriminator: string | null = null;

    if (options.discriminators && author.bot && author.discriminator && !isNaN(Number(author.discriminator)) && Number(author.discriminator) !== 0) {
        discriminator = author.discriminator;
        // ボットの「ユーザー名」は表示名と同じものなので、表示名にはユーザー名を使う
        globalName = rawUsername;
    }

    const lowerUsername = rawUsername?.toLowerCase();
    const shorten = (name: string | null) => {
        if (!name) return null;
        if (options.streamerMode && (options.truncateAll || name.toLowerCase() === lowerUsername)) return truncate(name);
        return name;
    };

    const username = !rawUsername ? null
        : options.streamerMode ? truncate(rawUsername)
        : rawUsername + (discriminator ? `#${discriminator}` : "");

    return {
        user: username,
        display: shorten(globalName),
        nick: shorten(author.nick || null),
        friend: options.inGuild && options.friendOnlyInDms ? null : shorten(friendName || null),
        custom: options.inGuild && options.customOnlyInDms ? null : shorten(customName || null)
    };
}

export interface NamePart {
    prefix: string;
    name: string;
    suffix: string;
    type: NameKey | "";
}

/** 同じ名前を消す。後ろのものを消すが、後ろがユーザー名でほかに別の名前があるときは、前のものを消す */
export function removeDuplicateNames(parts: NamePart[]): NamePart[] {
    const list: (NamePart | null)[] = parts.slice();
    const prioritizeUsername = new Set(parts.map(part => part.name.toLowerCase())).size > 1;
    for (let i = list.length - 1; i >= 1; i--) {
        for (let j = i - 1; j >= 0; j--) {
            const later = list[i], earlier = list[j];
            if (!later || !earlier || later.name.toLowerCase() !== earlier.name.toLowerCase()) continue;
            if (later.type === "user" && prioritizeUsername) list[j] = null;
            else list[i] = null;
        }
    }
    return list.filter((part): part is NamePart => part !== null);
}

/** 書式に従って、出す名前を選ぶ（5 つまで） */
export function pickNames(template: string, names: Names, removeDuplicates: boolean): NamePart[] {
    const parts: NamePart[] = [];
    for (const item of splitTemplate(template)) {
        const { prefix, suffix, names: keys } = parseTemplateItem(item);
        for (const key of keys) {
            if (!(NAME_KEYS as readonly string[]).includes(key)) continue;
            const value = names[key as NameKey];
            if (value) {
                parts.push({ prefix, name: value, suffix, type: key as NameKey });
                break;
            }
        }
    }
    if (!parts.length) parts.push({ prefix: "", name: names.user || "Unknown", suffix: "", type: "" });
    const top = parts.slice(0, 5);
    return removeDuplicates ? removeDuplicateNames(top) : top;
}

/** 名前を 1 つの文字にする。最初の名前は飾りなし、2 つめからは「区切り＋前の飾り＋名前＋後ろの飾り」 */
export function joinNames(parts: NamePart[], separator: string): string {
    if (!parts.length) return "";
    return parts[0].name + parts.slice(1).map(part => separator + part.prefix + part.name + part.suffix).join("");
}

/** 「ユーザー ID=名前」を 1 行に 1 つ書いた文字を読む（iOS 版だけの、独自の名前の置き場所） */
export function parseCustomNames(text: string): Record<string, string> {
    const result: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
        const match = /^\s*(\d{5,25})\s*[=＝:：]\s*(.+?)\s*$/.exec(line);
        if (match) result[match[1]] = match[2];
    }
    return result;
}

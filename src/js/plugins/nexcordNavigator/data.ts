/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネルの中身（ピン留め・未読・最近・DM・サーバー・検索）を組み立てる。
// Discord のストアの読み方は stores.ts にまとめ、ここは渡された NavSource だけを見る（テストしやすいように）。

export interface NavChannel {
    id: string;
    name?: string;
    type?: number;
    guild_id?: string | null;
    icon?: string | null;
    recipients?: string[];
}

export interface NavGuild { id: string; name: string; }

export interface NavFolder { id?: string | number | null; name?: string | null; color?: number | null; guildIds: string[]; }

export interface NavSource {
    /** 自分の並び順のサーバー */
    guilds(): NavGuild[];
    folders(): NavFolder[];
    guild(id: string): NavGuild | undefined;
    /** サーバーの、開けるチャンネル（並び順） */
    channelsOf(guildId: string): NavChannel[];
    /** DM とグループ DM（新しい順） */
    privateChannels(): NavChannel[];
    channel(id: string): NavChannel | undefined;
    unread(channelId: string): boolean;
    mentions(channelId: string): number;
    /** 分からなければ undefined（そのときはチャンネルを見て数える） */
    guildUnread(guildId: string): boolean | undefined;
    guildMentions(guildId: string): number | undefined;
    muted(guildId: string | null, channelId?: string): boolean;
    dmName(channel: NavChannel): string;
    dmIcon(channel: NavChannel): string | undefined;
    guildIcon(guild: NavGuild): string | undefined;
}

export type NavKind = "channel" | "dm" | "guild";

export interface NavItem {
    key: string;
    kind: NavKind;
    id: string;
    guildId?: string;
    title: string;
    subtitle?: string;
    icon?: string;
    /** 絵がないときに出す字（# や名前の頭文字） */
    glyph: string;
    unread: boolean;
    mentions: number;
    muted: boolean;
    voice?: boolean;
}

/** チャンネルの種類（Discord の ChannelTypes） */
const TEXT_LIKE = new Set([0, 5, 15, 16]);
const VOICE = new Set([2, 13]);
const DM_TYPES = new Set([1, 3]);

export const channelKey = (id: string) => `c:${id}`;
export const guildKey = (id: string) => `g:${id}`;

export function parseKey(key: string): { kind: "c" | "g"; id: string; } | null {
    const match = /^([cg]):(\d{5,25})$/.exec(key);
    return match ? { kind: match[1] as "c" | "g", id: match[2] } : null;
}

export function isOpenable(channel: NavChannel | undefined) {
    if (!channel) return false;
    const type = channel.type ?? 0;
    return DM_TYPES.has(type) || TEXT_LIKE.has(type) || VOICE.has(type);
}

/** 名前の頭の 1 文字（絵がないときに出す） */
export function initial(name: string) {
    const trimmed = name.trim();
    return trimmed ? Array.from(trimmed)[0].toUpperCase() : "?";
}

function safe<T>(fn: () => T, fallback: T): T {
    try {
        return fn();
    } catch {
        return fallback;
    }
}

export function channelItem(src: NavSource, channel: NavChannel | undefined): NavItem | null {
    if (!channel || !isOpenable(channel)) return null;
    const type = channel.type ?? 0;
    const unread = safe(() => src.unread(channel.id), false);
    const mentions = safe(() => src.mentions(channel.id), 0) || 0;
    if (DM_TYPES.has(type)) {
        const title = safe(() => src.dmName(channel), "DM") || "DM";
        return {
            key: channelKey(channel.id), kind: "dm", id: channel.id, title,
            subtitle: type === 3 ? "グループ DM" : "DM",
            icon: safe(() => src.dmIcon(channel), undefined), glyph: initial(title),
            unread, mentions, muted: safe(() => src.muted(null, channel.id), false)
        };
    }
    const guildId = channel.guild_id ?? undefined;
    const guild = guildId ? safe(() => src.guild(guildId), undefined) : undefined;
    const voice = VOICE.has(type);
    return {
        key: channelKey(channel.id), kind: "channel", id: channel.id, guildId,
        title: channel.name || "チャンネル",
        subtitle: guild ? `${guild.name}${voice ? "・ボイス" : ""}` : voice ? "ボイス" : undefined,
        icon: undefined, glyph: "#",
        unread, mentions, muted: safe(() => src.muted(guildId ?? null, channel.id), false), voice
    };
}

export function guildItem(src: NavSource, guild: NavGuild): NavItem {
    const counted = safe(() => src.guildUnread(guild.id), undefined);
    const mentions = safe(() => src.guildMentions(guild.id), undefined);
    let unread = counted;
    let total = mentions ?? 0;
    if (counted === undefined || mentions === undefined) {
        const channels = safe(() => src.channelsOf(guild.id), []);
        if (counted === undefined) unread = channels.some(c => safe(() => src.unread(c.id), false));
        if (mentions === undefined) total = channels.reduce((n, c) => n + (safe(() => src.mentions(c.id), 0) || 0), 0);
    }
    return {
        key: guildKey(guild.id), kind: "guild", id: guild.id, title: guild.name || "サーバー",
        icon: safe(() => src.guildIcon(guild), undefined), glyph: initial(guild.name || "?"),
        unread: !!unread, mentions: total, muted: safe(() => src.muted(guild.id), false)
    };
}

export function itemForKey(src: NavSource, key: string): NavItem | null {
    const parsed = parseKey(key);
    if (!parsed) return null;
    if (parsed.kind === "g") {
        const guild = safe(() => src.guild(parsed.id), undefined);
        return guild ? guildItem(src, guild) : null;
    }
    return channelItem(src, safe(() => src.channel(parsed.id), undefined));
}

function itemsForKeys(src: NavSource, keys: readonly string[], limit: number) {
    const items: NavItem[] = [];
    for (const key of keys) {
        const item = itemForKey(src, key);
        if (item) items.push(item);
        if (items.length >= limit) break;
    }
    return items;
}

export const pinnedItems = (src: NavSource, keys: readonly string[], limit = 12) => itemsForKeys(src, keys, limit);
export const recentItems = (src: NavSource, keys: readonly string[], limit = 8) => itemsForKeys(src, keys, limit);

export function dmItems(src: NavSource, limit = 30) {
    const items: NavItem[] = [];
    for (const channel of safe(() => src.privateChannels(), [])) {
        const item = channelItem(src, channel);
        if (item) items.push(item);
        if (items.length >= limit) break;
    }
    return items;
}

/** 未読のチャンネルと DM。メンションの多い順、同じなら DM、サーバーの並び順。ミュートは、メンションがなければ出さない */
export function unreadItems(src: NavSource, limit = 40) {
    const found: { item: NavItem; order: number; }[] = [];
    let order = 0;
    for (const channel of safe(() => src.privateChannels(), [])) {
        const item = channelItem(src, channel);
        if (item && (item.unread || item.mentions) && (!item.muted || item.mentions)) found.push({ item, order: order++ });
    }
    for (const guild of safe(() => src.guilds(), [])) {
        const hasUnread = safe(() => src.guildUnread(guild.id), undefined);
        if (hasUnread === false && !safe(() => src.guildMentions(guild.id), 0)) continue;
        if (safe(() => src.muted(guild.id), false) && !safe(() => src.guildMentions(guild.id), 0)) continue;
        for (const channel of safe(() => src.channelsOf(guild.id), [])) {
            const item = channelItem(src, channel);
            if (item && (item.unread || item.mentions) && (!item.muted || item.mentions)) found.push({ item, order: order++ });
        }
    }
    found.sort((a, b) => b.item.mentions - a.item.mentions || a.order - b.order);
    return found.slice(0, limit).map(f => f.item);
}

/** 未読とメンションの数（見出しに出す） */
export function unreadSummary(src: NavSource) {
    const items = unreadItems(src, Infinity);
    return { unread: items.length, mentions: items.reduce((n, i) => n + i.mentions, 0) };
}

export interface GuildGroup { key: string; title?: string; color?: string; items: NavItem[]; }

export function colorOf(value: number | null | undefined) {
    return typeof value === "number" && value >= 0 ? `#${value.toString(16).padStart(6, "0").slice(-6)}` : undefined;
}

/** フォルダーごとのサーバー。フォルダーに入っていないサーバーは、名前のない組にする */
export function guildGroups(src: NavSource): GuildGroup[] {
    const groups: GuildGroup[] = [];
    const seen = new Set<string>();
    let loose: GuildGroup | undefined;
    const looseGroup = () => {
        if (!loose || groups[groups.length - 1] !== loose) {
            loose = { key: `loose-${groups.length}`, items: [] };
            groups.push(loose);
        }
        return loose;
    };
    for (const folder of safe(() => src.folders(), [])) {
        const guilds = (folder.guildIds ?? []).map(id => safe(() => src.guild(id), undefined)).filter((g): g is NavGuild => !!g);
        if (!guilds.length) continue;
        guilds.forEach(g => seen.add(g.id));
        const items = guilds.map(g => guildItem(src, g));
        if (folder.id != null && (folder.name || guilds.length > 1)) {
            groups.push({ key: `folder-${folder.id}`, title: folder.name || "フォルダー", color: colorOf(folder.color), items });
        } else {
            looseGroup().items.push(...items);
        }
    }
    const rest = safe(() => src.guilds(), []).filter(g => !seen.has(g.id));
    if (rest.length) looseGroup().items.push(...rest.map(g => guildItem(src, g)));
    return groups;
}

/** 検索のため、全角・半角とカタカナ・ひらがなの違いをならす */
export function normalize(text: string) {
    return text.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60)).replace(/\s+/g, "");
}

/** サーバー・チャンネル・DM を名前で探す。名前の頭から合うもの、未読のものを先に出す */
export function searchItems(src: NavSource, query: string, limit = 40) {
    const q = normalize(query);
    if (!q) return [];
    const found: { item: NavItem; score: number; }[] = [];
    const consider = (item: NavItem | null) => {
        if (!item) return;
        const hit = normalize(item.title).indexOf(q);
        if (hit < 0) return;
        const score = (hit === 0 ? 0 : 10) - (item.mentions ? 4 : 0) - (item.unread ? 2 : 0) + (item.muted ? 3 : 0) + (item.kind === "guild" ? -1 : 0);
        found.push({ item, score });
    };
    for (const channel of safe(() => src.privateChannels(), [])) consider(channelItem(src, channel));
    for (const guild of safe(() => src.guilds(), [])) {
        consider(guildItem(src, guild));
        for (const channel of safe(() => src.channelsOf(guild.id), [])) consider(channelItem(src, channel));
    }
    found.sort((a, b) => a.score - b.score);
    return found.slice(0, limit).map(f => f.item);
}

/** 最近開いたものの先頭に足す（同じものは前から消す） */
export function addRecent(keys: readonly string[], key: string, max = 12) {
    if (!parseKey(key)) return [...keys];
    return [key, ...keys.filter(k => k !== key)].slice(0, max);
}

/** ピン留めを付けたり外したりする。付けると末尾に足す */
export function togglePin(keys: readonly string[], key: string, max = 12) {
    if (keys.includes(key)) return keys.filter(k => k !== key);
    if (!parseKey(key)) return [...keys];
    return [...keys, key].slice(-max);
}

/** 保存されていた並びを読む（おかしな値は捨てる） */
export function readKeys(value: unknown, max = 12) {
    if (!Array.isArray(value)) return [];
    const keys: string[] = [];
    for (const v of value) {
        if (typeof v === "string" && parseKey(v) && !keys.includes(v)) keys.push(v);
        if (keys.length >= max) break;
    }
    return keys;
}

/** ホーム画面のメニューに出す項目（整理パネルと、最近のチャンネル 3 つまで） */
export function shortcutItems(src: NavSource, recent: readonly string[]) {
    const items: { type: string; title: string; subtitle?: string; icon: string; userInfo?: Record<string, string>; }[] = [
        { type: "navigator", title: "整理パネル", subtitle: "サーバー・チャンネル・DM", icon: "square.grid.2x2" }
    ];
    for (const item of recentItems(src, recent, 6)) {
        if (item.kind === "guild") continue;
        items.push({
            type: "channel",
            title: item.kind === "channel" ? `#${item.title}` : item.title,
            subtitle: item.subtitle,
            icon: item.kind === "dm" ? "bubble.left" : "number",
            userInfo: { channelId: item.id, ...(item.guildId ? { guildId: item.guildId } : {}) }
        });
        if (items.length >= 4) break;
    }
    return items;
}

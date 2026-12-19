/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネルの中身（ピン留め・未読・最近・DM・サーバー・フォルダ・検索）を組み立てる。
// Discord のストアの読み方は stores.ts にまとめ、ここは渡された NavSource だけを見る（テストしやすいように）。
// フォルダは 3 種類：自動でまとまるフォルダ（メンション・未読・よく使う・通話中・ミュート中）、自分で作るフォルダ
// （名前・色・アイコンを付け、長押ししてからサーバーを押すと入る）、Discord のフォルダ（そのまま見せる）。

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
    /** そのサーバーのボイスチャンネルにいる人の数。分からなければ undefined */
    voiceUsers?(guildId: string): number | undefined;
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
    /** チャンネルのとき、そのサーバーの名前と絵（どこのチャンネルかを絵で見分けられるように） */
    parentTitle?: string;
    parentIcon?: string;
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

// ループの中で safe(() => …) を作らないための入口（Hermes では、ループの中で作った関数がループの変数を
// 1 回ごとに分けて覚えないため。その場で呼ぶだけなら害はないが、形をそろえて検査で見つけやすくする。api/patcher.ts を参照）
function guildOf(src: NavSource, id: string) {
    return safe(() => src.guild(id), undefined);
}

function channelsOfGuild(src: NavSource, id: string) {
    return safe(() => src.channelsOf(id), []);
}

/** 未読があるかもしれないサーバーか（分からなければ、あるかもしれないとする）。ミュートは、メンションがあるときだけ */
function mayHaveUnread(src: NavSource, id: string) {
    const mentions = () => safe(() => src.guildMentions(id), 0);
    if (safe(() => src.guildUnread(id), undefined) === false && !mentions()) return false;
    if (safe(() => src.muted(id), false) && !mentions()) return false;
    return true;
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
        icon: undefined, glyph: voice ? "🔊" : "#",
        parentTitle: guild?.name, parentIcon: guild ? safe(() => src.guildIcon(guild), undefined) : undefined,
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
        if (!mayHaveUnread(src, guild.id)) continue;
        for (const channel of channelsOfGuild(src, guild.id)) {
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

/** 未読をサーバーごとにまとめたもの。DM は guild なしの組 */
export interface UnreadGroup { key: string; guild?: NavItem; items: NavItem[]; mentions: number; }

/**
 * 未読をサーバーごとにまとめる（どこのサーバーの未読かが一目で分かるように）。
 * メンションのある組を先に、そのあとは DM、サーバーの並び順
 */
export function unreadGroups(src: NavSource, limit = Infinity): UnreadGroup[] {
    const groups = new Map<string, UnreadGroup>();
    const order: string[] = [];
    for (const item of unreadItems(src, Infinity)) {
        const key = item.kind === "dm" ? "dm" : `g:${item.guildId ?? "?"}`;
        let group = groups.get(key);
        if (!group) {
            const guild = item.guildId ? guildOf(src, item.guildId) : undefined;
            group = { key, guild: guild ? guildItem(src, guild) : undefined, items: [], mentions: 0 };
            groups.set(key, group);
            order.push(key);
        }
        group.items.push(item);
        group.mentions += item.mentions;
    }
    const list = order.map(k => groups.get(k)!);
    list.sort((a, b) => (b.mentions > 0 ? 1 : 0) - (a.mentions > 0 ? 1 : 0) || (a.key === "dm" ? -1 : b.key === "dm" ? 1 : 0) || order.indexOf(a.key) - order.indexOf(b.key));
    return list.slice(0, limit);
}

// ---- フォルダ ----

export type FolderKind = "auto" | "mine" | "discord";

export interface NavFolderView {
    id: string;
    kind: FolderKind;
    name: string;
    /** 色（#rrggbb） */
    color: string;
    /** アイコン（Nexcord-UI-Icons のフォルダ・自動のフォルダの絵） */
    icon: FolderIcon | AutoFolderIcon;
    guildIds: string[];
    /** 自動のフォルダの説明 */
    hint?: string;
}

/** 自分で作るフォルダ（設定に保存する形） */
export interface SavedFolder { id: string; name: string; color: string; icon: FolderIcon; guildIds: string[]; }

export const FOLDER_COLORS = ["#f47fb2", "#ff8a65", "#ffca28", "#66bb6a", "#29b6f6", "#7986cb", "#ab47bc", "#8d6e63", "#90a4ae"] as const;
/** 自分のフォルダに付けられるアイコン（ui/uiIcons.ts の名前）と、その呼び名 */
export const FOLDER_ICONS = [
    ["folderFolder", "フォルダ"], ["folderGame", "ゲーム"], ["folderMusic", "音楽"], ["folderBook", "本"], ["folderStudy", "勉強"],
    ["folderWork", "仕事"], ["folderArt", "アート"], ["folderStar", "星"], ["folderSakura", "桜"], ["folderFlame", "炎"],
    ["folderConversation", "会話"], ["folderTools", "工具"], ["folderClover", "四つ葉"], ["folderPaw", "肉球"], ["folderMovie", "映画"],
    ["folderSports", "スポーツ"], ["folderSchool", "学校"]
] as const;
export type FolderIcon = typeof FOLDER_ICONS[number][0];
export type AutoFolderIcon = "autoMentions" | "autoUnread" | "autoFrequent" | "autoInCall" | "autoMuted" | "autoDiscordFolder";
const FOLDER_ICON_NAMES: readonly string[] = FOLDER_ICONS.map(([name]) => name);
/** v0.0.43 までの絵文字から、近いアイコンへ（保存してあるフォルダを読むとき） */
const ICON_OF_EMOJI: Readonly<Record<string, FolderIcon>> = {
    "📁": "folderFolder", "🎮": "folderGame", "🎵": "folderMusic", "📚": "folderBook", "💼": "folderWork", "🎨": "folderArt",
    "⭐": "folderStar", "🌸": "folderSakura", "🔥": "folderFlame", "💬": "folderConversation", "🛠️": "folderTools", "🍀": "folderClover",
    "🐾": "folderPaw", "🎬": "folderMovie", "⚽": "folderSports", "🏫": "folderSchool"
};

/** フォルダのアイコンの呼び名（読み上げ用） */
export function folderIconLabel(icon: string) {
    return FOLDER_ICONS.find(([name]) => name === icon)?.[1] ?? "フォルダ";
}

function readFolderIcon(f: Record<string, unknown>): FolderIcon {
    if (typeof f.icon === "string" && FOLDER_ICON_NAMES.includes(f.icon)) return f.icon as FolderIcon;
    if (typeof f.emoji === "string" && ICON_OF_EMOJI[f.emoji]) return ICON_OF_EMOJI[f.emoji];
    return "folderFolder";
}
const MAX_FOLDERS = 24;
const MAX_FOLDER_NAME = 24;

/** 保存されていたフォルダを読む（おかしな値は捨てる） */
export function readFolders(value: unknown): SavedFolder[] {
    if (!Array.isArray(value)) return [];
    const folders: SavedFolder[] = [];
    const seen = new Set<string>();
    for (const v of value) {
        if (!v || typeof v !== "object") continue;
        const f = v as Record<string, unknown>;
        const id = typeof f.id === "string" && /^[a-z0-9-]{1,40}$/.test(f.id) ? f.id : "";
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const guildIds = Array.isArray(f.guildIds) ? [...new Set(f.guildIds.filter((g): g is string => typeof g === "string" && /^\d{5,25}$/.test(g)))].slice(0, 200) : [];
        folders.push({
            id,
            name: typeof f.name === "string" && f.name.trim() ? f.name.trim().slice(0, MAX_FOLDER_NAME) : "フォルダ",
            color: typeof f.color === "string" && /^#[0-9a-f]{6}$/i.test(f.color) ? f.color.toLowerCase() : FOLDER_COLORS[0],
            icon: readFolderIcon(f),
            guildIds
        });
        if (folders.length >= MAX_FOLDERS) break;
    }
    return folders;
}

/** 新しいフォルダ。名前は「フォルダ 1」「フォルダ 2」…と重ならないように付ける */
export function newFolder(existing: readonly SavedFolder[], now = Date.now()): SavedFolder {
    let n = existing.length + 1;
    const names = new Set(existing.map(f => f.name));
    while (names.has(`フォルダ ${n}`)) n++;
    return { id: `f-${now.toString(36)}`, name: `フォルダ ${n}`, color: FOLDER_COLORS[existing.length % FOLDER_COLORS.length], icon: "folderFolder", guildIds: [] };
}

/** フォルダにサーバーを入れたり出したりする。入れたら true */
export function toggleGuild(folder: SavedFolder, guildId: string): { folder: SavedFolder; added: boolean; } {
    const added = !folder.guildIds.includes(guildId);
    return { folder: { ...folder, guildIds: added ? [...folder.guildIds, guildId] : folder.guildIds.filter(g => g !== guildId) }, added };
}

export function renameFolder(folder: SavedFolder, name: string): SavedFolder {
    const trimmed = name.trim().slice(0, MAX_FOLDER_NAME);
    return trimmed ? { ...folder, name: trimmed } : folder;
}

/**
 * 自動でまとまるフォルダ。中身のないものは出さない。
 * usage は、サーバーを開いた回数（state.ts が数える）
 */
export function autoFolders(src: NavSource, usage: Readonly<Record<string, number>> = {}): NavFolderView[] {
    const guilds = safe(() => src.guilds(), []);
    const items = guilds.map(g => guildItem(src, g));
    const folders: NavFolderView[] = [];
    const add = (id: string, name: string, icon: AutoFolderIcon, color: string, hint: string, ids: string[]) => {
        if (ids.length) folders.push({ id: `auto-${id}`, kind: "auto", name, icon, color, hint, guildIds: ids });
    };
    add("mentions", "メンション", "autoMentions", "#f04747", "自分あてのメッセージがあるサーバー", items.filter(i => i.mentions > 0).sort((a, b) => b.mentions - a.mentions).map(i => i.id));
    add("unread", "未読", "autoUnread", "#f47fb2", "新しいメッセージがあるサーバー（ミュートは除く）", items.filter(i => i.unread && !i.muted).map(i => i.id));
    const frequent = Object.entries(usage).filter(([id, n]) => n > 0 && guilds.some(g => g.id === id)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => id);
    add("frequent", "よく使う", "autoFrequent", "#ffca28", "よく開くサーバー", frequent);
    if (src.voiceUsers) {
        add("voice", "通話中", "autoInCall", "#43b581", "ボイスチャンネルに人がいるサーバー", items.filter(i => (safe(() => src.voiceUsers!(i.id), 0) ?? 0) > 0).map(i => i.id));
    }
    add("muted", "ミュート中", "autoMuted", "#90a4ae", "通知を切っているサーバー", items.filter(i => i.muted).map(i => i.id));
    return folders;
}

/** Discord で作ったフォルダ（2 つ以上入っているもの） */
export function discordFolders(src: NavSource): NavFolderView[] {
    const folders: NavFolderView[] = [];
    for (const folder of safe(() => src.folders(), [])) {
        const ids = (folder.guildIds ?? []).filter(id => !!safe(() => src.guild(id), undefined));
        if (folder.id == null || ids.length < 2 && !folder.name) continue;
        if (!ids.length) continue;
        folders.push({ id: `discord-${folder.id}`, kind: "discord", name: folder.name || "フォルダ", color: colorOf(folder.color) ?? "#7289da", icon: "autoDiscordFolder", guildIds: ids });
    }
    return folders;
}

export function mineFolderViews(saved: readonly SavedFolder[]): NavFolderView[] {
    return saved.map(f => ({ id: f.id, kind: "mine" as const, name: f.name, color: f.color, icon: f.icon, guildIds: [...f.guildIds] }));
}

/** フォルダの中身（開かずに分かるように、サーバーの絵と未読の数） */
export function folderContents(src: NavSource, folder: NavFolderView) {
    const items: NavItem[] = [];
    for (const id of folder.guildIds) {
        const guild = guildOf(src, id);
        if (guild) items.push(guildItem(src, guild));
    }
    return {
        items,
        unread: items.filter(i => i.unread && !i.muted).length,
        mentions: items.reduce((n, i) => n + i.mentions, 0)
    };
}

/** サーバーを開いた回数を数える（多すぎるものは少ないほうから消す） */
export function countUsage(usage: Readonly<Record<string, number>>, guildId: string, max = 60): Record<string, number> {
    if (!/^\d{5,25}$/.test(guildId)) return { ...usage };
    const next: Record<string, number> = { ...usage, [guildId]: (usage[guildId] ?? 0) + 1 };
    const entries = Object.entries(next);
    if (entries.length <= max) return next;
    return Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, max));
}

export function readUsage(value: unknown): Record<string, number> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const usage: Record<string, number> = {};
    for (const [id, n] of Object.entries(value as Record<string, unknown>)) {
        if (/^\d{5,25}$/.test(id) && typeof n === "number" && Number.isFinite(n) && n > 0) usage[id] = Math.min(Math.round(n), 1e6);
    }
    return usage;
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
        for (const channel of channelsOfGuild(src, guild.id)) consider(channelItem(src, channel));
    }
    found.sort((a, b) => a.score - b.score);
    return found.slice(0, limit).map(f => f.item);
}

/** 検索の結果を、サーバー・チャンネル・DM の組に分ける（目当てを見つけやすいように） */
export function searchSections(src: NavSource, query: string, limit = 50) {
    const results = searchItems(src, query, limit);
    const sections: { title: string; items: NavItem[]; }[] = [
        { title: "サーバー", items: results.filter(i => i.kind === "guild") },
        { title: "チャンネル", items: results.filter(i => i.kind === "channel") },
        { title: "DM", items: results.filter(i => i.kind === "dm") }
    ];
    return sections.filter(s => s.items.length);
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

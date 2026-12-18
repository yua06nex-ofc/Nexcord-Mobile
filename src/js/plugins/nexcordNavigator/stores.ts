/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネルが Discord のストアを読むところ。版によって関数の名前が違うことがあるので、いくつかの名前を順に試す。
// サーバーとユーザーの絵は、Discord 自身が使う cdn.discordapp.com の小さい絵（64 px）を使う。

import { log } from "../../logger";
import { byProps, byStoreName, find } from "../../metro";
import type { NavChannel, NavFolder, NavGuild, NavSource } from "./data";

type Store = Record<string, any> | undefined;

const CDN = "https://cdn.discordapp.com";

function store(name: string): Store {
    try {
        return find(byStoreName(name)) as Store;
    } catch {
        return undefined;
    }
}

function call<T>(target: Store, names: string[], args: unknown[], check: (value: unknown) => value is T): T | undefined {
    for (const name of names) {
        const fn = target?.[name];
        if (typeof fn !== "function") continue;
        try {
            const value = fn.apply(target, args);
            if (check(value)) return value;
        } catch { }
    }
    return undefined;
}

const isArray = (v: unknown): v is any[] => Array.isArray(v);
const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === "object";
const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isString = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** snowflake の大きい順（新しい順） */
function newerFirst(a: string | undefined | null, b: string | undefined | null) {
    const x = a ?? "", y = b ?? "";
    return x.length !== y.length ? y.length - x.length : y < x ? -1 : y > x ? 1 : 0;
}

function lastMessageOf(channel: any): string | undefined {
    return channel?.lastMessageId ?? channel?.last_message_id ?? undefined;
}

function userName(user: any) {
    return user?.globalName || user?.global_name || user?.username || "";
}

function avatarUrl(user: any): string | undefined {
    if (!user) return undefined;
    try {
        const url = user.getAvatarURL?.(undefined, 64, false);
        if (isString(url) && /^https:/.test(url)) return url;
    } catch { }
    if (isString(user.avatar)) return `${CDN}/avatars/${user.id}/${user.avatar}.png?size=64`;
    return undefined;
}

/** Discord のストアから整理パネルの中身を読む。開くたびに作る（ストアはそのとき探す） */
export function discordSource(): NavSource {
    const Guilds = store("GuildStore");
    const Sorted = store("SortedGuildStore");
    const Channels = store("ChannelStore");
    const GuildChannels = store("GuildChannelStore");
    const ReadState = store("ReadStateStore");
    const GuildReadState = store("GuildReadStateStore");
    const GuildSettings = store("UserGuildSettingsStore");
    const Users = store("UserStore");
    const PrivateSort = store("PrivateChannelSortStore");
    const VoiceStates = store("VoiceStateStore");

    const guild = (id: string): NavGuild | undefined => {
        const g = call(Guilds, ["getGuild"], [id], isObject);
        return g ? { id: String(g.id ?? id), name: String(g.name ?? "") } : undefined;
    };

    const guildIds = (): string[] => {
        const flat = call(Sorted, ["getFlattenedGuildIds"], [], isArray);
        if (flat?.length) return flat.map(String);
        const folders = call(Sorted, ["getGuildFolders"], [], isArray);
        if (folders?.length) return folders.flatMap((f: any) => Array.isArray(f?.guildIds) ? f.guildIds.map(String) : []);
        const all = call(Guilds, ["getGuilds"], [], isObject);
        return all ? Object.keys(all) : [];
    };

    const channel = (id: string): NavChannel | undefined => call(Channels, ["getChannel", "getBasicChannel"], [id], isObject) as NavChannel | undefined;

    return {
        guilds: () => guildIds().map(guild).filter((g): g is NavGuild => !!g),
        folders: (): NavFolder[] => {
            const folders = call(Sorted, ["getGuildFolders"], [], isArray);
            if (!folders?.length) return guildIds().map(id => ({ guildIds: [id] }));
            return folders.map((f: any) => ({
                id: f?.folderId ?? f?.id ?? null,
                name: f?.folderName ?? f?.name ?? null,
                color: f?.folderColor ?? f?.color ?? null,
                guildIds: Array.isArray(f?.guildIds) ? f.guildIds.map(String) : []
            }));
        },
        guild,
        channelsOf: (guildId: string): NavChannel[] => {
            const grouped = call(GuildChannels, ["getChannels"], [guildId], isObject);
            if (grouped && (Array.isArray(grouped.SELECTABLE) || Array.isArray(grouped.VOCAL))) {
                return [...(grouped.SELECTABLE ?? []), ...(grouped.VOCAL ?? [])].map((e: any) => e?.channel ?? e).filter(isObject) as NavChannel[];
            }
            const selectable = call(GuildChannels, ["getSelectableChannels"], [guildId], isArray);
            if (selectable) return selectable.map((e: any) => e?.channel ?? e).filter(isObject) as NavChannel[];
            const mutable = call(Channels, ["getMutableGuildChannelsForGuild"], [guildId], isObject);
            if (!mutable) return [];
            return (Object.values(mutable) as any[]).filter(c => c && c.type !== 4).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
        },
        privateChannels: (): NavChannel[] => {
            const sorted = call(PrivateSort, ["getSortedPrivateChannels", "getPrivateChannelIds"], [], isArray)
                ?? call(Channels, ["getSortedPrivateChannels", "getPrivateChannelIds"], [], isArray);
            if (sorted?.length) return sorted.map((c: any) => typeof c === "string" ? channel(c) : c).filter(isObject) as NavChannel[];
            const all = call(Channels, ["getMutablePrivateChannels"], [], isObject);
            return all ? (Object.values(all) as any[]).sort((a, b) => newerFirst(lastMessageOf(a), lastMessageOf(b))) : [];
        },
        channel,
        unread: id => call(ReadState, ["hasUnread"], [id], isBoolean) ?? false,
        mentions: id => call(ReadState, ["getMentionCount"], [id], isNumber) ?? 0,
        guildUnread: id => call(GuildReadState, ["hasUnread"], [id], isBoolean),
        guildMentions: id => call(GuildReadState, ["getMentionCount"], [id], isNumber),
        muted: (guildId, channelId) => {
            if (channelId) {
                return call(GuildSettings, ["isGuildOrCategoryOrChannelMuted"], [guildId, channelId], isBoolean)
                    ?? call(GuildSettings, ["isChannelMuted"], [guildId, channelId], isBoolean) ?? false;
            }
            return guildId ? call(GuildSettings, ["isMuted"], [guildId], isBoolean) ?? false : false;
        },
        dmName: c => {
            if (c.name) return c.name;
            const names = (c.recipients ?? []).map(id => userName(call(Users, ["getUser"], [id], isObject))).filter(Boolean);
            const raw = (c as any).rawRecipients;
            if (!names.length && Array.isArray(raw)) names.push(...raw.map(userName).filter(Boolean));
            return names.join(", ") || "DM";
        },
        dmIcon: c => {
            if (c.type === 3) return c.icon ? `${CDN}/channel-icons/${c.id}/${c.icon}.png?size=64` : undefined;
            const id = c.recipients?.[0];
            return avatarUrl(id ? call(Users, ["getUser"], [id], isObject) : (c as any).rawRecipients?.[0]);
        },
        voiceUsers: VoiceStates ? (guildId: string) => {
            const states = call(VoiceStates, ["getVoiceStates"], [guildId], isObject);
            return states ? Object.keys(states).length : undefined;
        } : undefined,
        guildIcon: g => {
            const record = call(Guilds, ["getGuild"], [g.id], isObject);
            try {
                const url = record?.getIconURL?.(64, false);
                if (isString(url) && /^https:/.test(url)) return url;
            } catch { }
            return isString(record?.icon) ? `${CDN}/icons/${g.id}/${record.icon}.png?size=64` : undefined;
        }
    };
}

/** 診断用：見つかったストア */
export function storeReport() {
    const names = ["GuildStore", "SortedGuildStore", "ChannelStore", "GuildChannelStore", "ReadStateStore", "GuildReadStateStore", "UserGuildSettingsStore", "PrivateChannelSortStore", "VoiceStateStore"];
    return names.filter(n => !store(n)).join(", ") || "すべてある";
}

/** 未読をまとめて既読にする（Discord の「既読にする」と同じ BULK_ACK）。既読にした数を返す */
export function markRead(channelIds: string[]) {
    const ReadState = store("ReadStateStore");
    const dispatcher = find(byProps("dispatch", "subscribe", "_actionHandlers"));
    if (typeof dispatcher?.dispatch !== "function") return 0;
    const channels: { channelId: string; messageId: string; readStateType: number; }[] = [];
    for (const id of channelIds) {
        const messageId = call(ReadState, ["lastMessageId"], [id], isString)
            ?? lastMessageOf(call(store("ChannelStore"), ["getChannel"], [id], isObject));
        if (messageId) channels.push({ channelId: id, messageId, readStateType: 0 });
    }
    if (!channels.length) return 0;
    try {
        dispatcher.dispatch({ type: "BULK_ACK", context: "APP", channels })?.catch?.(() => { });
        return channels.length;
    } catch (err) {
        log("warn", "整理パネル：既読にできませんでした", err);
        return 0;
    }
}

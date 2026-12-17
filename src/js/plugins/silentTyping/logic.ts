/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/silentTyping（Vencord, GPL-3.0-or-later）の判定の部分。
 * getEffectiveList・isExplicitlyDisallowed・isImplicitlyAllowed・toggleLocation と同じ規則を、
 * Discord の部品に頼らない関数にした（テストできるように）。
 */

export interface TypingSettings {
    enabledGlobally: boolean;
    defaultHidden: boolean;
    enabledLocations: string;
    disabledLocations: string;
    alwaysEnableInActiveVoiceChat: boolean;
    temporaryEnableThresholdServers: number;
    temporaryEnableThresholdDirectMessages: number;
}

/** カンマで区切った ID の一覧 */
export function parseList(value: string | undefined) {
    return (value ?? "").split(",").map(x => x.trim()).filter(Boolean);
}

/** 一覧にそのチャンネルかサーバーが入っているか（前の版の isAllowed と同じ） */
export function inList(list: string[], channelId: string, guildId?: string) {
    return list.includes(channelId) || (!!guildId && list.includes(guildId));
}

/** いま使う一覧。「デフォルトの非表示」がオンなら「無効な場所」、オフなら「有効な場所」 */
export function effectiveList(s: Pick<TypingSettings, "defaultHidden" | "enabledLocations" | "disabledLocations">) {
    return parseList(s.defaultHidden ? s.disabledLocations : s.enabledLocations);
}

/** 設定の上で、この場所では入力中を隠すか */
export function isExplicitlyDisallowed(s: TypingSettings, channelId: string, guildId?: string) {
    if (!s.enabledGlobally) return false;
    const list = effectiveList(s);
    return s.defaultHidden ? !inList(list, channelId, guildId) : inList(list, channelId, guildId);
}

export interface TypingContext {
    channelId: string;
    guildId?: string;
    /** チャンネルが見つかったか（見つからなければ例外の扱いはしない。Windows 版と同じ） */
    channelFound: boolean;
    /** 接続しているボイスチャンネル */
    voiceChannelId?: string | null;
    /** そのチャンネルで自分が最後に送ったメッセージの時刻（ミリ秒） */
    lastOwnMessageAt?: number;
    now: number;
}

/**
 * 設定とは別に、入力中を出してよい場合か。
 * 0：なし、1：接続中のボイスチャンネル、2：送ったばかり（Windows 版の isImplicitlyAllowed と同じ値）
 */
export function implicitReason(s: TypingSettings, ctx: TypingContext): 0 | 1 | 2 {
    if (!ctx.channelFound) return 0;
    if (s.alwaysEnableInActiveVoiceChat && ctx.voiceChannelId && ctx.voiceChannelId === ctx.channelId) return 1;
    const seconds = ctx.guildId ? s.temporaryEnableThresholdServers : s.temporaryEnableThresholdDirectMessages;
    if (!(seconds > 0)) return 0;
    const at = ctx.lastOwnMessageAt;
    if (typeof at === "number" && Number.isFinite(at) && ctx.now < at + seconds * 1000) return 2;
    return 0;
}

/** 自分の入力中を相手に送らないか */
export function shouldHideTyping(s: TypingSettings, ctx: TypingContext) {
    return isExplicitlyDisallowed(s, ctx.channelId, ctx.guildId) && !implicitReason(s, ctx);
}

/** 一覧に ID を足す・外す。書き込む設定の名前と、新しい値を返す（Windows 版の toggleLocation と同じ） */
export function toggleLocation(s: Pick<TypingSettings, "defaultHidden" | "enabledLocations" | "disabledLocations">, id: string) {
    const list = effectiveList(s);
    const index = list.indexOf(id);
    if (index === -1) list.push(id);
    else list.splice(index, 1);
    return { key: s.defaultHidden ? "disabledLocations" as const : "enabledLocations" as const, value: list.join(", ") };
}

/** どこの指定で決まっているか（入力欄のボタンの説明と同じ考え方） */
export function locationOf(s: Pick<TypingSettings, "defaultHidden" | "enabledLocations" | "disabledLocations">, channelId: string, guildId?: string): "guild" | "channel" | "global" {
    const list = effectiveList(s);
    if (guildId && list.includes(guildId)) return "guild";
    if (list.includes(channelId)) return "channel";
    return "global";
}

/** Discord のメッセージの時刻（Date・moment・数・文字）をミリ秒にする。読めなければ undefined */
export function toMillis(value: unknown): number | undefined {
    if (value == null) return undefined;
    if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
    if (typeof value === "string") {
        const n = Date.parse(value);
        return Number.isNaN(n) ? undefined : n;
    }
    if (typeof value === "object") {
        const v = value as { getTime?: () => number; valueOf?: () => unknown; };
        try {
            if (typeof v.getTime === "function") return toMillis(v.getTime());
            if (typeof v.valueOf === "function") {
                const raw = v.valueOf();
                if (raw !== value) return toMillis(raw);
            }
        } catch { }
    }
    return undefined;
}

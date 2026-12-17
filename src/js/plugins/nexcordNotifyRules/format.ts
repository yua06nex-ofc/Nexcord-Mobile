/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordNotifyRules/index.tsx の notify の文の作り方の移植。
 * 文言は Windows 版の日本語（notifyRules.*）と同じ。
 */

/** ルールの数の上限（Windows 版の MAX_RULES と同じ） */
export const MAX_RULES = 50;
/** 欄の長さの上限（Windows 版と同じ。ルール名は 40、ほかは 1000） */
export const NAME_MAX = 40;
export const FIELD_MAX = 1000;
/** 本文はこの長さで切る */
const BODY_MAX = 180;

/** 通知の見出し（notifyRules.notificationTitle）。名前のないルールは「通知ルール」 */
export function notificationTitle(name: string, ruleName: string) {
    return `${name}（${ruleName || "通知ルール"}）`;
}

/** 通知の本文。サーバーなら「サーバー名 #チャンネル名」、DM なら「DM」を頭に付ける */
export function notificationBody(guildName: string | undefined, channelName: string | undefined, content: string) {
    const place = guildName !== undefined ? `${guildName} #${channelName ?? ""}` : "DM";
    const body = content || "添付ファイル";
    return `${place}: ${body.length > BODY_MAX ? body.slice(0, BODY_MAX) + "…" : body}`;
}

/** 送った人の呼び名（フレンドのニックネーム → 表示名 → ユーザー名） */
export function displayName(nickname: unknown, author: { global_name?: unknown; globalName?: unknown; username?: unknown; } | undefined) {
    for (const value of [nickname, author?.global_name, author?.globalName, author?.username]) {
        if (typeof value === "string" && value) return value;
    }
    return "?";
}

/**
 * 既定のアバターの番号（Discord の決まり）。
 * 新しいユーザー名の人（discriminator が 0）は (ID >> 22) % 6、前からの人は discriminator % 5。
 * Hermes の版によって BigInt がないことがあるので、ID の割り算は 10 進の文字のまま行う。
 */
export function defaultAvatarIndex(userId: string, discriminator?: string) {
    const tag = Number(discriminator);
    if (discriminator && discriminator !== "0" && Number.isFinite(tag)) return tag % 5;
    if (!/^\d+$/.test(userId)) return 0;
    const SHIFT = 4194304; // 2 ** 22
    const MOD = SHIFT * 6;
    let rest = 0;
    for (const digit of userId) rest = (rest * 10 + Number(digit)) % MOD;
    return Math.floor(rest / SHIFT);
}

/** アバターの画像の URL（Windows 版の IconUtils.getUserAvatarURL と同じ CDN） */
export function avatarUrl(user: { id?: unknown; avatar?: unknown; discriminator?: unknown; } | undefined) {
    if (!user || typeof user.id !== "string") return undefined;
    if (typeof user.avatar === "string" && user.avatar) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`;
    return `https://cdn.discordapp.com/embed/avatars/${defaultAvatarIndex(user.id, typeof user.discriminator === "string" ? user.discriminator : undefined)}.png`;
}

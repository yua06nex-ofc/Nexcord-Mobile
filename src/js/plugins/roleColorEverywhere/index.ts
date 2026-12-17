/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/roleColorEverywhere（Vencord, GPL-3.0-or-later）の移植。
 * iOS 版はチャットをネイティブが描くので、メッセージの行のデータ（api/messageRows.ts）を書き換える。
 *   - チャットのメンション（本文・返信・埋め込みの説明）を、その人の最上位のロールの色にする
 *   - メッセージの本文の色に、送信者のロールの色を混ぜる
 * メンバー一覧のロールの見出し・ボイスチャンネル・リアクションした人の一覧・投票の結果は、
 * iOS ではネイティブの画面か、まだ場所が分からないので変えられない。
 * Windows 版の CustomUserColors・EditUsers の色は、iOS 版にそのプラグインがないので使わない。
 */

import { addRowTransform, getStore, mapContentNodes, rowAuthorId, rowGuildId, setRowField, type NativeRow, type RowMessage } from "../../api/messageRows";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { getSettings } from "../../api/settings";
import { mentionColorPatch, parseHexColor, tintArgb } from "./colors";

const NAME = "RoleColorEverywhere";

const settings = definePluginSettings({
    chatMentions: { type: "boolean", label: "チャットのメンション", description: "チャットのメンションにロールの色を付けます。", default: true },
    colorChatMessages: { type: "boolean", label: "メッセージに色を付ける", description: "送信者のロールの色に合わせて、チャットのメッセージに色を付けます。", default: false },
    messageSaturation: {
        type: "slider",
        label: "メッセージの色の強さ",
        description: "メッセージに混ぜるロールの色の強さです。",
        markers: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
        unit: "%",
        default: 30,
        disabled: (): boolean => getSettings().plugins[NAME]?.colorChatMessages !== true
    }
});

/** 診断に出す状態 */
export const roleColorEverywhereState = { status: "止まっている", mentions: 0, tinted: 0 };

function hasFeature(guild: any, feature: string) {
    const features = guild?.features;
    try {
        if (typeof features?.has === "function") return features.has(feature) === true;
        if (Array.isArray(features)) return features.includes(feature);
    } catch { }
    return false;
}

function memberOf(guildId: string | undefined, userId: string) {
    if (!guildId) return null;
    try {
        return getStore("GuildMemberStore")?.getMember?.(guildId, userId) ?? null;
    } catch {
        return null;
    }
}

/** グラデーションのロールの色を使えるサーバーか（Windows 版と同じく ENHANCED_ROLE_COLORS を見る） */
function canUseGradient(guildId: string | undefined) {
    return !!guildId && hasFeature(getStore("GuildStore")?.getGuild?.(guildId), "ENHANCED_ROLE_COLORS");
}

function colorMentions(content: unknown, guildId: string | undefined): unknown {
    return mapContentNodes(content, node => {
        if (node.type !== "mention" || typeof node.userId !== "string" || !Array.isArray(node.content)) return;
        const nodeGuildId = typeof node.guildId === "string" ? node.guildId : guildId;
        const patch = mentionColorPatch(memberOf(nodeGuildId, node.userId), canUseGradient(nodeGuildId));
        if (!patch) return;
        roleColorEverywhereState.mentions++;
        return { ...node, ...patch };
    });
}

function colorEmbeds(message: RowMessage, guildId: string | undefined) {
    const embeds = message.embeds;
    if (!Array.isArray(embeds)) return;
    let copy: unknown[] | undefined;
    embeds.forEach((embed, i) => {
        if (!embed || typeof embed !== "object" || !Array.isArray(embed.description)) return;
        const description = colorMentions(embed.description, guildId);
        if (description === embed.description) return;
        if (!copy) copy = embeds.slice();
        copy[i] = { ...embed, description };
    });
    if (copy) setRowField(message, "embeds", copy);
}

function tintText(message: RowMessage, record: any, guildId: string | undefined) {
    const saturation = settings.store.messageSaturation;
    if (!settings.store.colorChatMessages || saturation <= 0 || typeof message.textColor !== "number") return;
    // 送れなかったメッセージは色を変えない（見分けがつかなくなるため）
    if (message.state === "SEND_FAILED" || record?.state === "SEND_FAILED") return;
    const authorId = rowAuthorId(message, record);
    if (!authorId) return;
    const member = memberOf(guildId, authorId);
    const role = parseHexColor(member?.colorStrings?.primaryColor ?? member?.colorString);
    if (role === null) return;
    if (setRowField(message, "textColor", tintArgb(message.textColor, role, saturation))) roleColorEverywhereState.tinted++;
}

function transform(row: NativeRow, record: any) {
    const message = row.message;
    const guildId = rowGuildId(message, record);
    if (settings.store.chatMentions) {
        if (Array.isArray(message.content)) {
            const content = colorMentions(message.content, guildId);
            if (content !== message.content) setRowField(message, "content", content);
        }
        colorEmbeds(message, guildId);
        const reference = message.referencedMessage;
        const reply = reference?.message;
        if (reply && typeof reply === "object" && Array.isArray(reply.content)) {
            const replyGuildId = typeof reply.guildId === "string" ? reply.guildId : guildId;
            const content = colorMentions(reply.content, replyGuildId);
            // 返信の部分は、ほかの行と同じものを使っていることがあるので、写しを作る
            if (content !== reply.content) setRowField(message, "referencedMessage", { ...reference, message: { ...reply, content } });
        }
    }
    tintText(message, record, guildId);
}

let off: (() => void) | undefined;

export default definePlugin({
    name: NAME,
    description: "できるだけ多くの場所に、最上位のロールの色を付けます",
    note: "iOS 版では、チャットのメンション（返信・埋め込みの中も）とメッセージの本文に色を付けます。メンバー一覧のロールの見出し・ボイスチャンネル・リアクションした人の一覧・投票の結果は、まだ変えられません。本文の色は、iPhone のチャットが色を 1 つしか持たないので、本文の文字全体に混ぜます。設定の変更は、新しく表示されたメッセージから反映されます",
    settings,
    start() {
        if (off) return;
        off = addRowTransform(transform, { order: 0, name: NAME });
        roleColorEverywhereState.status = "動いている";
    },
    stop() {
        off?.();
        off = undefined;
        roleColorEverywhereState.status = "止まっている";
    }
});

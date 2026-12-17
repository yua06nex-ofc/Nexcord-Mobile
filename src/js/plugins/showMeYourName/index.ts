/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/showMeYourName（Vencord, GPL-3.0-or-later）の移植。
 * 独自の名前・フレンドのニックネーム・サーバーのニックネーム・表示名・ユーザー名を、書式どおりに並べて出す。
 * iOS 版はチャットをネイティブが描くので、メッセージの行のデータ（api/messageRows.ts）の名前の文字を書き換える。
 * 名前ごとの色・グラデーション・フォント・エフェクトは付けられない（名前は 1 つの文字・1 つの色で描かれるため）。
 * 入力中の表示・メンバー一覧・入力補完・プロフィール・ボイスチャンネル・リアクションには、まだ出せない。
 * 独自の名前は、Windows 版の右クリックメニューの代わりに、設定に「ユーザー ID=名前」と書いて決める。
 */

import { addRowTransform, getStore, mapContentNodes, rowAuthorId, rowGuildId, setRowField, type NativeRow, type RowMessage } from "../../api/messageRows";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { isValidTemplate, joinNames, type Names, parseCustomNames, pickNames, processNames } from "./names";

const settings = definePluginSettings({
    messages: { type: "boolean", label: "メッセージ", description: "メッセージにカスタム名の形式を表示します。", default: true },
    replies: { type: "boolean", label: "返信", description: "返信にカスタム名の形式を表示します。", default: true },
    mentions: { type: "boolean", label: "メンション", description: "メンションにカスタム名の形式を表示します。", default: true },
    includedNames: {
        type: "string",
        label: "名前の書式",
        description: "ユーザー名、表示名、ニックネーム、フレンド名、独自の名前を出す順番です。{user}・{display}・{nick}・{friend}・{custom} を使います。{custom, friend, nick} のようにカンマで区切ると、前の名前がないときに次の名前を使います。名前ごとに、前と後ろに記号を 3 文字まで付けられます。",
        default: "{custom, friend, nick} [{display}] (@{user})",
        isValid: value => isValidTemplate(value) || "書式が正しくありません。{user} などを 4 つまで、前後の飾りは記号 3 文字までにしてください。"
    },
    nameSeparator: { type: "string", label: "区切り", description: "名前の間に使う区切りの文字です。初期値は半角の空白 1 つです。", default: " " },
    removeDuplicates: { type: "boolean", label: "同じ名前をまとめる", description: "同じ名前があれば消して、違う名前だけを残します。", default: true },
    hideDefaultAtSign: { type: "boolean", label: "「@」を隠す", description: "メンションや返信で、名前の前に付く「@」を隠します。メンションか返信を表示するときだけ使われます。", default: false },
    discriminators: { type: "boolean", label: "ボットに識別子を付ける", description: "ボットのユーザー名に識別子（#0000）を付けます。ボットは同じユーザー名のものがあるので、見分けられるようになります。", default: true },
    truncateAllNamesWithStreamerMode: { type: "boolean", label: "配信モードではすべての名前を短く", description: "配信モード中は、ユーザー名だけでなく、すべての名前を短くします。", default: true },
    friendNameOnlyInDirectMessages: { type: "boolean", label: "フレンドの名前は DM だけ", description: "フレンドの名前は DM でだけ表示し、サーバーでは表示しません。", default: false },
    customNameOnlyInDirectMessages: { type: "boolean", label: "独自の名前は DM だけ", description: "独自の名前は DM でだけ表示し、サーバーでは表示しません。", default: false },
    customNicknames: {
        type: "string",
        label: "独自の名前",
        description: "1 行に 1 人ずつ「ユーザー ID=名前」と書きます。ID は Discord の「開発者モード」をオンにして、プロフィールからコピーできます。",
        placeholder: "123456789012345678=あだ名",
        multiline: true,
        default: ""
    }
});

/** 診断に出す状態 */
export const showMeYourNameState = { status: "止まっている", renamed: 0, mentions: 0 };

let customCache = { text: "", names: {} as Record<string, string> };

function customNames() {
    const text = settings.store.customNicknames;
    if (text !== customCache.text) customCache = { text, names: parseCustomNames(text) };
    return customCache.names;
}

/** ユーザーの名前を書式どおりに並べる。名前が分からなければ null */
export function nameFor(userId: string, guildId: string | undefined, author?: any): string | null {
    const user = author ?? getStore("UserStore")?.getUser?.(userId);
    if (!user || typeof user !== "object") return null;
    const member = !author && guildId ? getStore("GuildMemberStore")?.getMember?.(guildId, userId) : null;
    const store = settings.store;
    const names: Names = processNames(
        {
            username: typeof user.username === "string" ? user.username : null,
            globalName: typeof user.globalName === "string" ? user.globalName : typeof user.global_name === "string" ? user.global_name : null,
            nick: typeof member?.nick === "string" ? member.nick : null,
            bot: user.bot === true,
            discriminator: typeof user.discriminator === "string" ? user.discriminator : null
        },
        getStore("RelationshipStore")?.getNickname?.(userId),
        customNames()[userId],
        {
            streamerMode: getStore("StreamerModeStore")?.enabled === true,
            truncateAll: store.truncateAllNamesWithStreamerMode,
            discriminators: store.discriminators,
            inGuild: !!guildId,
            friendOnlyInDms: store.friendNameOnlyInDirectMessages,
            customOnlyInDms: store.customNameOnlyInDirectMessages
        }
    );
    if (!names.user) return null;
    return joinNames(pickNames(store.includedNames, names, store.removeDuplicates), store.nameSeparator);
}

/** 本文の中のユーザーへのメンションの文字を変える（ノードは写しを作る） */
function renameMentions(content: unknown, guildId: string | undefined): unknown {
    const symbol = settings.store.hideDefaultAtSign ? "" : "@";
    return mapContentNodes(content, node => {
        if (node.type !== "mention" || typeof node.userId !== "string" || !Array.isArray(node.content) || node.content.length !== 1) return;
        const text = node.content[0];
        if (!text || text.type !== "text" || typeof text.content !== "string" || !text.content.startsWith("@")) return;
        const name = nameFor(node.userId, typeof node.guildId === "string" ? node.guildId : guildId);
        if (!name || symbol + name === text.content) return;
        showMeYourNameState.mentions++;
        return { ...node, content: [{ ...text, content: symbol + name }] };
    });
}

function renameReply(message: RowMessage, guildId: string | undefined) {
    const reference = message.referencedMessage;
    const reply = reference?.message;
    if (!reply || typeof reply !== "object") return;
    let next: RowMessage | undefined;

    if (settings.store.replies && typeof reply.username === "string" && typeof reply.authorId === "string") {
        const name = nameFor(reply.authorId, typeof reply.guildId === "string" ? reply.guildId : guildId);
        // 返信の名前は「@」で始まることがある
        const symbol = reply.username.startsWith("@") && !settings.store.hideDefaultAtSign ? "@" : "";
        if (name && symbol + name !== reply.username) next = { ...reply, username: symbol + name };
    }
    if (settings.store.mentions && Array.isArray(reply.content)) {
        const content = renameMentions(reply.content, guildId);
        if (content !== reply.content) next = { ...(next ?? reply), content };
    }
    // 返信の部分は、ほかの行と同じものを使っていることがあるので、写しを作って差し替える
    if (next) setRowField(message, "referencedMessage", { ...reference, message: next });
}

function transform(row: NativeRow, record: any) {
    const message = row.message;
    const guildId = rowGuildId(message, record);

    if (settings.store.messages && typeof message.username === "string") {
        const authorId = rowAuthorId(message, record);
        // Webhook の送信者はユーザーではないので、メッセージに付いている送信者の情報をそのまま使う
        const isWebhook = !!record?.webhookId && !record?.interaction;
        const name = authorId ? nameFor(authorId, guildId, isWebhook ? record.author : undefined) : null;
        if (name && name !== message.username && setRowField(message, "username", name)) showMeYourNameState.renamed++;
    }
    if (settings.store.mentions && Array.isArray(message.content)) {
        const content = renameMentions(message.content, guildId);
        if (content !== message.content) setRowField(message, "content", content);
    }
    renameReply(message, guildId);
}

let off: (() => void) | undefined;

export default definePlugin({
    name: "ShowMeYourName",
    description: "独自のニックネーム、フレンドのニックネーム、サーバーのニックネーム、表示名、ユーザー名を好きな組み合わせでチャットに表示します。",
    note: "iOS 版では、チャットのメッセージ・返信・メンションの名前を変えます。名前ごとの色・グラデーション・フォント・エフェクトは付けられません（iPhone のチャットは名前を 1 つの文字・1 つの色で描くため）。入力中の表示・メンバー一覧・入力補完・プロフィール・ボイスチャンネル・リアクションにはまだ出せません。独自の名前は、Windows 版の右クリックメニューの代わりに、下の「独自の名前」に書きます。設定の変更は、新しく表示されたメッセージから反映されます",
    settings,
    start() {
        if (off) return;
        off = addRowTransform(transform, { order: -10, name: "ShowMeYourName" });
        showMeYourNameState.status = "動いている";
    },
    stop() {
        off?.();
        off = undefined;
        showMeYourNameState.status = "止まっている";
    }
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/platformIndicators（Vencord, GPL-3.0-or-later）の移植。
 * その人がどの端末（パソコン・スマホ・ブラウザ・ゲーム機・VR）で使っているかを出す。
 * Windows 版は状態の色の付いた絵を名前の横に出すが、iOS 版はチャットをネイティブが描くので、
 * メッセージの行のデータ（api/messageRows.ts）の名前の後ろに、端末の絵文字を付ける。
 * メンバー一覧・プロフィールには、まだ出せない。状態の色分けもない。
 */

import { addRowTransform, getStore, rowAuthorId, setRowField, type NativeRow } from "../../api/messageRows";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { ownClientStatus, platformMarks } from "./platforms";

const settings = definePluginSettings({
    messages: { type: "boolean", label: "メッセージ", description: "メッセージの名前の後ろに、使っている端末の印を出します。", default: true },
    showBots: { type: "boolean", label: "ボットにも出す", description: "ボットにも端末の印を出します。", default: false }
});

/** 診断に出す状態 */
export const platformIndicatorsState = { status: "止まっている", marked: 0 };

function clientStatusOf(userId: string): unknown {
    try {
        const me = getStore("AuthenticationStore")?.getId?.() ?? getStore("UserStore")?.getCurrentUser?.()?.id;
        if (userId === me) {
            const own = ownClientStatus(getStore("SessionsStore")?.getSessions?.());
            if (Object.keys(own).length) return own;
        }
        return getStore("PresenceStore")?.getClientStatus?.(userId);
    } catch {
        return undefined;
    }
}

function transform(row: NativeRow, record: any) {
    if (!settings.store.messages) return;
    const message = row.message;
    if (typeof message.username !== "string" || !message.username) return;
    const authorId = rowAuthorId(message, record);
    if (!authorId) return;
    const user = getStore("UserStore")?.getUser?.(authorId) ?? record?.author;
    if (user?.bot === true && !settings.store.showBots) return;
    const marks = platformMarks(clientStatusOf(authorId));
    if (!marks || message.username.endsWith(marks)) return;
    if (setRowField(message, "username", `${message.username} ${marks}`)) platformIndicatorsState.marked++;
}

let off: (() => void) | undefined;

export default definePlugin({
    name: "PlatformIndicators",
    description: "ユーザーが使っている端末（パソコン・スマホ・ブラウザなど）の印を付けます",
    note: "iOS 版では、チャットのメッセージの名前の後ろに、端末の絵文字（🖥️ 📱 🌐 🎮 🥽）を付けます。状態の色分け・メンバー一覧・プロフィールの印はまだありません。印はメッセージが描かれたときの状態で、あとから状態が変わっても描き直されるまで変わりません。iPhone の Discord が状態を知らない人（大きなサーバーの人など）には出ないことがあります",
    settings,
    start() {
        if (off) return;
        off = addRowTransform(transform, { order: 20, name: "PlatformIndicators" });
        platformIndicatorsState.status = "動いている";
    },
    stop() {
        off?.();
        off = undefined;
        platformIndicatorsState.status = "止まっている";
    }
});

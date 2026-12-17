/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/messageLatency（Vencord, GPL-3.0-or-later）の移植。
 * 送ってから届くまでに時間がかかったメッセージに目印を付ける。
 * Windows 版は名前の横に棒の絵（ツールチップ付き）を出すが、iOS 版はチャットをネイティブが描くので、
 * メッセージの行のデータ（api/messageRows.ts）の時刻の文字の後ろに「⏱3秒遅れ」のように付ける。
 */

import { addRowTransform, getStore, setRowField, type NativeRow } from "../../api/messageRows";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { LATENCY_MARK, latencyData, latencyLabel } from "./latency";

const settings = definePluginSettings({
    latency: { type: "number", label: "目印を出す遅れ（秒）", description: "この秒数より遅れて届いたメッセージに目印を付けます。", default: 2, min: 0 },
    detectDiscordKotlin: { type: "boolean", label: "古い Android 版を見分ける", description: "古い Android 版の Discord から送られたらしいメッセージにも目印を付けます。", default: true },
    showMillis: { type: "boolean", label: "ミリ秒も出す", description: "遅れをミリ秒まで出します。", default: false },
    ignoreSelf: { type: "boolean", label: "自分のメッセージには付けない", description: "自分のメッセージには目印を付けません。", default: false }
});

/** 診断に出す状態 */
export const messageLatencyState = { status: "止まっている", marked: 0 };

function myId(): string | undefined {
    try {
        const id = getStore("AuthenticationStore")?.getId?.() ?? getStore("UserStore")?.getCurrentUser?.()?.id;
        return typeof id === "string" ? id : undefined;
    } catch {
        return undefined;
    }
}

function transform(row: NativeRow, record: any) {
    const message = row.message;
    if (!record || typeof message.timestamp !== "string" || !message.timestamp || message.timestamp.includes(LATENCY_MARK)) return;
    const data = latencyData(
        { id: record.id, nonce: record.nonce, isBot: record.author?.bot === true, isSelf: !!record.author?.id && record.author.id === myId() },
        settings.store
    );
    if (!data) return;
    if (setRowField(message, "timestamp", `${message.timestamp} ${latencyLabel(data)}`)) messageLatencyState.marked++;
}

let off: (() => void) | undefined;

export default definePlugin({
    name: "MessageLatency",
    description: "送信に設定の秒数以上かかったメッセージに目印を表示します",
    note: "Windows 版は名前の横に棒の絵を出しますが、iOS 版はメッセージの時刻の後ろに「⏱3秒遅れ」のように文字で出します（iPhone のチャットには絵を足せないため）。目印の色分けはありません。設定の変更は、新しく表示されたメッセージから反映されます",
    settings,
    start() {
        if (off) return;
        off = addRowTransform(transform, { order: 10, name: "MessageLatency" });
        messageLatencyState.status = "動いている";
    },
    stop() {
        off?.();
        off = undefined;
        messageLatencyState.status = "止まっている";
    }
});

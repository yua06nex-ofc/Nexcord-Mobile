/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 送信・編集の直前にメッセージを書き換える仕組み（Windows 版の MessageEvents API と同じ役目）。
// Discord の MessageActions.sendMessage(channelId, message, …) と editMessage(channelId, messageId, message) を包む。
// リスナーが { cancel: true } を返したら送らない。

import { log } from "../logger";
import { byProps, waitFor } from "../metro";
import { instead } from "./patcher";

export interface MessageObject {
    content: string;
    [key: string]: unknown;
}

export type SendListener = (channelId: string, message: MessageObject) => void | { cancel?: boolean; } | Promise<unknown>;
export type EditListener = (channelId: string, messageId: string, message: MessageObject) => void | { cancel?: boolean; } | Promise<unknown>;

const sendListeners = new Set<SendListener>();
const editListeners = new Set<EditListener>();

export const messageEventsState = { status: "未発見" };

export function addPreSendListener(listener: SendListener) {
    sendListeners.add(listener);
    return () => { sendListeners.delete(listener); };
}

export function addPreEditListener(listener: EditListener) {
    editListeners.add(listener);
    return () => { editListeners.delete(listener); };
}

/** リスナーを順に動かす。どれかが送信を止めたら true */
function run<A extends unknown[]>(listeners: Set<(...args: A) => unknown>, args: A, label: string) {
    for (const listener of listeners) {
        try {
            const result = listener(...args) as { cancel?: boolean; } | undefined;
            if (result && typeof result === "object" && result.cancel) return true;
        } catch (err) {
            log("error", `${label}の処理でエラーが出ました`, err);
        }
    }
    return false;
}

function isMessage(value: unknown): value is MessageObject {
    return !!value && typeof value === "object" && typeof (value as MessageObject).content === "string";
}

/** sendMessage と editMessage を包む。起動時に一度呼ぶ */
export function installMessageEvents() {
    waitFor(byProps("sendMessage", "editMessage"), actions => {
        try {
            instead(actions, "sendMessage", (args, original) => {
                const [channelId, message] = args;
                if (isMessage(message) && run(sendListeners, [channelId, message], "送信前")) return Promise.resolve();
                return original(...args);
            });
            instead(actions, "editMessage", (args, original) => {
                const [channelId, messageId, message] = args;
                if (isMessage(message) && run(editListeners, [channelId, messageId, message], "編集前")) return Promise.resolve();
                return original(...args);
            });
            messageEventsState.status = "組み込み済み";
        } catch (err) {
            messageEventsState.status = "組み込めず";
            log("error", "メッセージの送信の処理に組み込めませんでした", err);
        }
    });
}

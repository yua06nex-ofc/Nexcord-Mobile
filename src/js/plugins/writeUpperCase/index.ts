/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/writeUpperCase（Equicord, GPL-3.0-or-later, by Samwich, KrystalSkull）の移植。
 * 文の分け方と「大文字にしない言葉」の判定は Windows 版と同じ。
 * Windows 版は「, 」（カンマと空白）でしか区切れず、欄を空にするとどの文も大文字にならなくなるので、
 * iOS 版はカンマの前後の空白を問わず区切り、空の言葉は無視する（保存の形は同じ）。
 */

import { addPreSendListener, type MessageObject } from "../../api/messageEvents";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";

const settings = definePluginSettings({
    blockedWords: {
        type: "string",
        label: "大文字にしない言葉",
        description: "大文字にしない文字列（カンマ区切り）",
        default: "http, https, ok",
        placeholder: "http, https, ok"
    }
});

/** 「大文字にしない言葉」の一覧 */
export function parseBlockedWords(blockedWords: string) {
    return blockedWords.split(",").map(word => word.trim().toLocaleLowerCase()).filter(Boolean);
}

/** 文ごとに、最初の文字を大文字にする。変わったら true */
export function capitalize(msg: MessageObject, blockedWords: string) {
    if (typeof msg.content !== "string" || !msg.content) return false;
    const blocked = parseBlockedWords(blockedWords);
    const before = msg.content;
    const sentences = before.split(/(?<=[.!?]+['")\]]*)(\s+)/);
    msg.content = sentences.map((element, i) => {
        if (i % 2 === 1) return element;
        if (blocked.some(word => element.toLowerCase().startsWith(word))) return element;
        return element.charAt(0).toUpperCase() + element.slice(1);
    }).join("");
    return msg.content !== before;
}

/** 診断に出す様子 */
export const writeUpperCaseState = { status: "止まっている", changed: 0 };

let off: (() => void) | undefined;

export default definePlugin({
    name: "WriteUpperCase",
    description: "入力欄の各文の最初の文字を大文字にします",
    note: "送信するメッセージに効きます（編集には効きません。Windows 版と同じ）",
    settings,
    start() {
        off?.();
        off = addPreSendListener((_, msg) => {
            if (capitalize(msg, settings.store.blockedWords)) writeUpperCaseState.changed++;
        });
        writeUpperCaseState.status = "動いている";
    },
    stop() {
        off?.();
        off = undefined;
        writeUpperCaseState.status = "止まっている";
    }
});

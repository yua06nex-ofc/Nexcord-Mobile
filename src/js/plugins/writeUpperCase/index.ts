/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/writeUpperCase（Equicord, GPL-3.0-or-later, by Samwich, KrystalSkull）の移植。
 */

import { addPreSendListener, type MessageObject } from "../../api/messageEvents";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";

const settings = definePluginSettings({
    blockedWords: { type: "string", label: "大文字にしない言葉", description: "「, 」（カンマと空白）で区切る", default: "http, https, ok" }
});

export function capitalize(msg: MessageObject, blockedWords: string) {
    const blocked = blockedWords.split(", ");
    const sentences = msg.content.split(/(?<=[.!?]+['")\]]*)(\s+)/);
    msg.content = sentences.map((element, i) => {
        if (i % 2 === 1) return element;
        if (blocked.some(word => element.toLowerCase().startsWith(word.toLocaleLowerCase()))) return element;
        return element.charAt(0).toUpperCase() + element.slice(1);
    }).join("");
}

let off: (() => void) | undefined;

export default definePlugin({
    name: "WriteUpperCase",
    description: "送信するメッセージの各文の最初の英字を大文字にします",
    settings,
    start() {
        off = addPreSendListener((_, msg) => capitalize(msg, settings.store.blockedWords));
    },
    stop() {
        off?.();
    }
});

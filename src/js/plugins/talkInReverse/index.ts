/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/talkInReverse（Equicord, GPL-3.0-or-later, by Tolgchu）の移植。
 * Windows 版は入力欄のボタンで切り替えるが、iOS 版はこのプラグインの入り切りで切り替える。
 */

import { addPreSendListener } from "../../api/messageEvents";
import { definePlugin } from "../../api/plugins";

let off: (() => void) | undefined;

/** 文字（絵文字などのサロゲートペアを含む）の順を逆にする */
export function reverseText(text: string) {
    return Array.from(text).reverse().join("");
}

export default definePlugin({
    name: "TalkInReverse",
    description: "送信するメッセージの文字を逆順にします",
    note: "入力欄のボタンはありません。このスイッチで入り切りします",
    start() {
        off = addPreSendListener((_, msg) => {
            if (msg.content) msg.content = reverseText(msg.content);
        });
    },
    stop() {
        off?.();
    }
});

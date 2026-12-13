/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/signature（Equicord, GPL-3.0-or-later）の移植。
 * 入力欄のボタン・右クリックメニュー・/signature は iOS 版にはない。このプラグインの入り切りで切り替える。
 */

import { addPreSendListener } from "../../api/messageEvents";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";

const settings = definePluginSettings({
    name: { type: "string", label: "署名", default: "a chronic discord user" },
    textHeader: { type: "string", label: "署名の前に付ける記号", description: "空にすると何も付けない", default: ">" }
});

export function sign(content: string, name: string, header: string) {
    return `${content}\n${header ? header + " " : ""}${name}`;
}

let off: (() => void) | undefined;

export default definePlugin({
    name: "Signature",
    description: "送信するメッセージの最後に署名を付けます",
    note: "入力欄のボタンと /signature はありません",
    settings,
    start() {
        off = addPreSendListener((_, msg) => {
            msg.content = sign(msg.content, settings.store.name, settings.store.textHeader);
        });
    },
    stop() {
        off?.();
    }
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/signature（Equicord, GPL-3.0-or-later）の移植。
 * 入力欄のボタン・右クリックメニュー・/signature は iOS 版にはない。
 * 代わりに、Windows 版と同じ「機能の切り替え」（isEnabled）の設定で入り切りできる。
 * 入力欄のボタンと右クリックメニューを出すかの設定（showIcon・contextMenu）は、iOS では意味がないので省いた。
 */

import { addPreSendListener } from "../../api/messageEvents";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";

const settings = definePluginSettings({
    isEnabled: {
        type: "boolean",
        label: "署名を付ける",
        description: "機能の切り替え",
        default: true
    },
    name: {
        type: "string",
        label: "署名",
        description: "メッセージの最後に追加される署名",
        default: "a chronic discord user"
    },
    textHeader: {
        type: "string",
        label: "署名の前の記号",
        description: "テキストの先頭に付けるヘッダー（空にすると何も付けません）",
        default: ">"
    }
});

/** 本文の最後に署名を足す（Windows 版の textProcessing と同じ形） */
export function sign(content: string, name: string, header: string) {
    return `${content}\n${header ? header + " " : ""}${name}`;
}

/** 署名を足すか。署名が空のときは、記号だけが付かないように何もしない */
export function shouldSign(isEnabled: boolean, name: string) {
    return isEnabled && !!name.trim();
}

/** 診断に出す様子 */
export const signatureState = { status: "止まっている", signed: 0 };

let off: (() => void) | undefined;

export default definePlugin({
    name: "Signature",
    description: "メッセージの最後に自動で付ける署名",
    note: "Windows 版の入力欄のボタン・右クリックメニュー・/signature はありません。設定の「署名を付ける」で入り切りできます",
    settings,
    start() {
        off?.();
        off = addPreSendListener((_, msg) => {
            const { isEnabled, name, textHeader } = settings.store;
            if (!shouldSign(isEnabled, name)) return;
            msg.content = sign(msg.content, name, textHeader);
            signatureState.signed++;
        });
        signatureState.status = "動いている";
    },
    stop() {
        off?.();
        off = undefined;
        signatureState.status = "止まっている";
    }
});

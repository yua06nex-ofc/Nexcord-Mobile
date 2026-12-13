/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/unindent（Vencord, GPL-3.0-or-later, by Ven）の移植。
 * 送信・編集するコードブロックの字下げを詰める。受け取ったメッセージの表示は iOS ではネイティブ側で描くため対象外。
 */

import { addPreEditListener, addPreSendListener, type MessageObject } from "../../api/messageEvents";
import { definePlugin } from "../../api/plugins";

export function unindent(str: string) {
    // 利用者はタブを送れないが、ボットは送れるので先に空白 4 つにそろえる
    str = str.replace(/\t/g, "    ");
    const minIndent = str.match(/^ *(?=\S)/gm)?.reduce((prev, curr) => Math.min(prev, curr.length), Infinity) ?? 0;
    if (!minIndent || minIndent === Infinity) return str;
    return str.replace(new RegExp(`^ {${minIndent}}`, "gm"), "");
}

export function unindentMessage(msg: MessageObject) {
    msg.content = msg.content.replace(/```(.|\n)*?```/g, m => {
        const lines = m.split("\n");
        if (lines.length < 2) return m; // 1 行のコードはそのまま
        let suffix = "";
        if (lines[lines.length - 1] === "```") suffix = lines.pop()!;
        return `${lines[0]}\n${unindent(lines.slice(1).join("\n"))}\n${suffix}`;
    });
}

const offs: (() => void)[] = [];

export default definePlugin({
    name: "Unindent",
    description: "送信・編集するコードブロックの先頭の字下げを詰めます",
    note: "受け取ったメッセージの表示には効きません（iOS ではメッセージをネイティブ側で描くため）",
    start() {
        offs.push(addPreSendListener((_, msg) => unindentMessage(msg)));
        offs.push(addPreEditListener((_c, _m, msg) => unindentMessage(msg)));
    },
    stop() {
        offs.splice(0).forEach(off => off());
    }
});

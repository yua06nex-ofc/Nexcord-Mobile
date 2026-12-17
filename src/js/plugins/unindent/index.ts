/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/unindent（Vencord, GPL-3.0-or-later, by Ven）の移植。
 * 送信・編集するコードブロックの字下げを詰める（Windows 版の onBeforeMessageSend・onBeforeMessageEdit と同じ）。
 * Windows 版は受け取ったメッセージの表示も書き換えるが、iOS ではメッセージをネイティブ側で描くため対象外。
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

/** メッセージの中のコードブロックの字下げを詰める。変わったら true */
export function unindentMessage(msg: MessageObject) {
    if (typeof msg.content !== "string" || !msg.content.includes("```")) return false;
    const before = msg.content;
    msg.content = before.replace(/```(.|\n)*?```/g, m => {
        const lines = m.split("\n");
        if (lines.length < 2) return m; // 1 行のコードはそのまま
        let suffix = "";
        if (lines[lines.length - 1] === "```") suffix = lines.pop()!;
        return `${lines[0]}\n${unindent(lines.slice(1).join("\n"))}\n${suffix}`;
    });
    return msg.content !== before;
}

/** 診断に出す様子 */
export const unindentState = { status: "止まっている", changed: 0 };

const offs: (() => void)[] = [];

function onMessage(msg: MessageObject) {
    if (unindentMessage(msg)) unindentState.changed++;
}

export default definePlugin({
    name: "Unindent",
    description: "コードブロックから先頭のインデントを削除します",
    note: "送信・編集するメッセージのコードブロックに効きます。受け取ったメッセージの表示には効きません（iOS ではメッセージをネイティブ側で描くため）",
    start() {
        offs.splice(0).forEach(off => off());
        offs.push(addPreSendListener((_, msg) => { onMessage(msg); }));
        offs.push(addPreEditListener((_c, _m, msg) => { onMessage(msg); }));
        unindentState.status = "動いている";
    },
    stop() {
        offs.splice(0).forEach(off => off());
        unindentState.status = "止まっている";
    }
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordShield の移植。
 * いまはトークンの送信を止める機能だけ。危ないリンクの警告は、メッセージの表示に手を入れる方法が
 * 決まってから足す（判定そのものは scan.ts に移植済み）。
 */

import { addPreEditListener, addPreSendListener } from "../../api/messageEvents";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { byProps, find } from "../../metro";
import { TOKEN_RE } from "./scan";

const settings = definePluginSettings({
    tokenGuard: { type: "boolean", label: "トークンの送信を止める", description: "アカウントのトークンらしい文字列を含むメッセージを送らない", default: true }
});

function warn() {
    const Alert = find(byProps("alert", "prompt"));
    try {
        Alert?.alert?.("送信を止めました", "このメッセージにはアカウントのトークンらしい文字列が含まれています。トークンを知られるとアカウントを乗っ取られます。");
    } catch { }
}

export function shouldBlock(content: string) {
    return settings.store.tokenGuard && TOKEN_RE.test(content);
}

const offs: (() => void)[] = [];

export default definePlugin({
    name: "NexcordShield",
    description: "トークンをうっかり送ってしまうのを防ぎます",
    note: "フィッシングや偽 Nitro のリンクの警告は、まだ iOS 版にはありません",
    enabledByDefault: true,
    settings,
    start() {
        const guard = (content: string) => {
            if (!shouldBlock(content)) return undefined;
            warn();
            return { cancel: true };
        };
        offs.push(addPreSendListener((_, msg) => guard(msg.content)));
        offs.push(addPreEditListener((_c, _m, msg) => guard(msg.content)));
    },
    stop() {
        offs.splice(0).forEach(off => off());
    }
});

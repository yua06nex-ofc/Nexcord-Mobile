/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/silentTyping（Vencord, GPL-3.0-or-later）の移植。
 * 自分の「入力中…」を相手に送らない。入力欄のボタン・右クリックメニュー・コマンドと、
 * 他の人の入力中の表示を隠す機能は iOS 版にはまだない。
 */

import { definePluginSettings } from "../../api/options";
import { instead } from "../../api/patcher";
import { definePlugin } from "../../api/plugins";
import { byProps, byStoreName, find, waitFor } from "../../metro";

const settings = definePluginSettings({
    allowedLocations: {
        type: "string",
        label: "入力中を出す場所",
        description: "チャンネル・DM・サーバーの ID をカンマで区切って入れると、そこでは入力中を出す",
        default: ""
    }
});

export function isAllowed(channelId: string, allowed: string, guildOf?: (id: string) => string | undefined) {
    const ids = allowed.split(",").map(x => x.trim()).filter(Boolean);
    if (!ids.length) return false;
    if (ids.includes(channelId)) return true;
    const guildId = guildOf?.(channelId);
    return !!guildId && ids.includes(guildId);
}

let off: (() => void) | undefined;
let active = false;

function guildOf(channelId: string) {
    const store = find(byStoreName("ChannelStore"));
    return store?.getChannel?.(channelId)?.guild_id as string | undefined;
}

export default definePlugin({
    name: "SilentTyping",
    description: "自分が入力中であることを相手に知らせません",
    note: "入力欄のボタンと、他の人の入力中を隠す設定はまだありません",
    settings,
    start() {
        active = true;
        waitFor(byProps("startTyping", "stopTyping"), typing => {
            if (!active || off) return;
            off = instead(typing, "startTyping", (args, original) => {
                if (isAllowed(String(args[0]), settings.store.allowedLocations, guildOf)) return original(...args);
                return undefined;
            });
        });
    },
    stop() {
        active = false;
        off?.();
        off = undefined;
    }
});

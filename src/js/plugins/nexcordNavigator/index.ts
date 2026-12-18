/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネル（iOS 版だけ）。サーバー・チャンネル・DM を 1 つのシートにまとめ、ピン留め・未読・最近・DM・フォルダーごとのサーバーで見せる。
// 名前で探せて、押すとそこへ移り、長押しでピン留めする。未読はまとめて既読にできる。
// 画面の左の端のつまみ、3 本の指の長押しのメニュー、ホーム画面の Discord のアイコンの長押しから開く。
// ホーム画面のメニューには、最近開いたチャンネル・DM も出す（押すとすぐそこが開く。NexcordTweak 0.0.16 から）。

import { definePlugin } from "../../api/plugins";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { requestTweak, tweakSupports } from "../../native/commands";
import { onNativeEvent } from "../../native/events";
import { navigateState, openChannel } from "../../native/navigate";
import { addOverlayLayer, closeSettings } from "../../ui/overlay";
import { h } from "../../ui/react";
import { channelKey, isOpenable, shortcutItems } from "./data";
import { settings, settingsHooks } from "./settings";
import { flushRecents, NAME, noteGuildUsage, noteRecent, recents } from "./state";
import { discordSource, storeReport } from "./stores";
import { navigatorState, NavigatorContent, NavigatorLayer, openNavigator } from "./ui";

export { openNavigator };

export const navigatorReport = () => ({
    stores: storeReport(),
    navigate: navigateState.via,
    opened: navigatorState.opened,
    jumps: navigatorState.jumps,
    failed: navigatorState.failed,
    shortcuts: shortcutState.status,
    recents: recents().length
});

const shortcutState = { status: "まだ" };
const COLD_START_DELAY_MS = 3500;
const RETRY_MS = 1500;
const STALE_MS = 2 * 60_000;

let active = false;
const offs: (() => void)[] = [];
let lastShortcuts = "";

// ---- 最近開いたもの ----

function watchSelected(store: any) {
    if (!active || typeof store?.addChangeListener !== "function") return;
    let last = "";
    const onChange = () => {
        try {
            const id = store.getChannelId?.();
            if (typeof id !== "string" || id === last) return;
            last = id;
            const channel = find(byStoreName("ChannelStore"))?.getChannel?.(id);
            if (isOpenable(channel)) {
                noteRecent(channelKey(id));
                // 自動のフォルダ「よく使う」のために、サーバーを開いた回数を数える
                if (typeof channel.guild_id === "string") noteGuildUsage(channel.guild_id);
            }
        } catch { }
    };
    store.addChangeListener(onChange);
    offs.push(() => store.removeChangeListener?.(onChange));
    onChange();
}

// ---- ホーム画面のメニュー ----

function updateShortcuts() {
    if (!active || !tweakSupports("setShortcuts")) return;
    let items: ReturnType<typeof shortcutItems> = [];
    try {
        if (settings.store.quickActions) items = shortcutItems(discordSource(), recents());
    } catch (err) {
        log("warn", "整理パネル：ホーム画面のメニューを作れませんでした", err);
        return;
    }
    const json = JSON.stringify(items);
    if (json === lastShortcuts) return;
    lastShortcuts = json;
    requestTweak("setShortcuts", { items }, 5000).then(result => {
        shortcutState.status = result.ok ? `${items.length} 項目を出している` : `出せなかった（${result.error ?? "?"}）`;
    }, () => { });
}

const handled = new Set<number>();

/** 開けるまで少しずつ待って試す（起動したばかりだと、Discord の画面の準備ができていない） */
function openWhenReady(channelId: string, guildId: string | null, delay: number, tries = 6) {
    setTimeout(() => {
        if (openChannel(channelId, guildId)) {
            shortcutState.status = "チャンネルを開いた";
            return;
        }
        if (tries > 1) openWhenReady(channelId, guildId, RETRY_MS, tries - 1);
        else shortcutState.status = "チャンネルを開けなかった";
    }, delay);
}

function handleShortcut(value: unknown, coldStart: boolean) {
    if (!value || typeof value !== "object") return;
    const shortcut = value as { type?: unknown; userInfo?: Record<string, unknown>; at?: unknown; };
    const at = Number(shortcut.at) || 0;
    if (handled.has(at) || Date.now() - at > STALE_MS) return;
    handled.add(at);
    if (shortcut.type === "navigator") {
        openNavigator();
        shortcutState.status = "整理パネルを開いた";
        return;
    }
    const channelId = shortcut.userInfo?.channelId;
    if (shortcut.type === "channel" && typeof channelId === "string") {
        const guildId = typeof shortcut.userInfo?.guildId === "string" ? shortcut.userInfo.guildId : null;
        openWhenReady(channelId, guildId, coldStart ? COLD_START_DELAY_MS : 300);
    }
}

function takeShortcut(coldStart: boolean) {
    if (!tweakSupports("takeShortcut")) return;
    requestTweak("takeShortcut", {}, 5000).then(result => {
        if (result.ok && result.shortcut) handleShortcut(result.shortcut, coldStart);
    }, () => { });
}

// ---- アプリの状態 ----

function watchAppState(appState: any) {
    if (!active || typeof appState?.addEventListener !== "function") return;
    try {
        const sub = appState.addEventListener("change", (next: string) => {
            if (next !== "background") return;
            flushRecents();
            updateShortcuts();
        });
        offs.push(() => sub?.remove?.());
    } catch (err) {
        log("warn", "整理パネル：アプリの状態を見張れませんでした", err);
    }
}

/** 設定のプラグインのページ。押したら設定を閉じてからそこへ移る */
function NavigatorPage() {
    return h(NavigatorContent, { onClose: closeSettings, delay: 450 });
}

export default definePlugin({
    name: NAME,
    description: "整理パネル。サーバー・チャンネル・DM を、ピン留め・未読・最近・DM・フォルダーごとのサーバーにまとめて見せます。名前で探せて、押すとそこへ移り、長押しでピン留めできます",
    note: "画面の左の端のつまみを押すか右へはらうと開きます。3 本の指で長押しして出るメニューと、ホーム画面の Discord のアイコンの長押し（NexcordTweak 0.0.16 から）からも開けます。未読はまとめて既読にできます",
    enabledByDefault: true,
    settings,
    Page: NavigatorPage,
    start() {
        active = true;
        offs.push(addOverlayLayer(NAME, NavigatorLayer));
        offs.push(waitFor(byStoreName("SelectedChannelStore"), watchSelected));
        offs.push(waitFor(byProps("addEventListener", "currentState"), watchAppState));
        offs.push(onNativeEvent("shortcut", payload => {
            // 起動中に押されたとき。tweak に残った分も消しておく
            handleShortcut(payload, false);
            takeShortcut(false);
        }));
        offs.push(onNativeEvent("openNavigator", () => openNavigator()));
        settingsHooks.quickActionsChanged = () => {
            lastShortcuts = "";
            updateShortcuts();
        };
        // メニューから起動したとき。tweak の返事は nexcord.js を読み終えてからでないと届かないので、少し待って頼む
        const timers = [setTimeout(() => takeShortcut(true), 1500), setTimeout(updateShortcuts, 5000)];
        offs.push(() => timers.forEach(clearTimeout));
    },
    stop() {
        active = false;
        settingsHooks.quickActionsChanged = undefined;
        flushRecents();
        for (const off of offs.splice(0)) {
            try { off(); } catch { }
        }
    }
});

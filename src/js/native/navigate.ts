/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord のチャンネル・DM・サーバーを開く。Discord 357 の iOS 版の modules/routing/transitionToGuild.tsx を使い、
// なければ ChannelActionCreators の selectChannel、それもなければ transitionTo を試す。

import { byProps, find, findByFilePath } from "../metro";

const ROUTING_PATH = "modules/routing/transitionToGuild.tsx";

export const navigateState = { via: "まだ使っていない" };

function routing(): Record<string, any> | undefined {
    const found = find(byProps("transitionToGuild"));
    if (typeof found?.transitionToGuild === "function") return found;
    const byPath = findByFilePath(ROUTING_PATH);
    return typeof byPath?.transitionToGuild === "function" ? byPath : undefined;
}

/** チャンネルか DM を開く。guildId がなければ DM として開く。開けたら true */
export function openChannel(channelId: string, guildId?: string | null) {
    const target = guildId || "@me";
    try {
        const r = routing();
        if (r) {
            r.transitionToGuild(target, channelId);
            navigateState.via = "transitionToGuild";
            return true;
        }
        const actions = find(byProps("selectChannel"));
        if (typeof actions?.selectChannel === "function") {
            actions.selectChannel({ guildId: guildId || null, channelId });
            navigateState.via = "selectChannel";
            return true;
        }
        const router = find(byProps("transitionTo", "replaceWith"));
        if (typeof router?.transitionTo === "function") {
            router.transitionTo(`/channels/${target}/${channelId}`);
            navigateState.via = "transitionTo";
            return true;
        }
        navigateState.via = "開く仕組みが見つからない";
    } catch (err) {
        navigateState.via = `エラー: ${String((err as Error)?.message ?? err).slice(0, 80)}`;
    }
    return false;
}

/** サーバーを開く（最後に見ていたチャンネルが開く） */
export function openGuild(guildId: string) {
    try {
        const r = routing();
        if (r) {
            r.transitionToGuild(guildId);
            navigateState.via = "transitionToGuild";
            return true;
        }
        const router = find(byProps("transitionTo", "replaceWith"));
        if (typeof router?.transitionTo === "function") {
            router.transitionTo(`/channels/${guildId}`);
            navigateState.via = "transitionTo";
            return true;
        }
        navigateState.via = "開く仕組みが見つからない";
    } catch (err) {
        navigateState.via = `エラー: ${String((err as Error)?.message ?? err).slice(0, 80)}`;
    }
    return false;
}

/** DM の一覧（@me）を開く。開けたら true */
export function openDirectMessages() {
    try {
        const r = routing();
        if (r) {
            r.transitionToGuild("@me");
            navigateState.via = "transitionToGuild";
            return true;
        }
        const router = find(byProps("transitionTo", "replaceWith"));
        if (typeof router?.transitionTo === "function") {
            router.transitionTo("/channels/@me");
            navigateState.via = "transitionTo";
            return true;
        }
        navigateState.via = "開く仕組みが見つからない";
    } catch (err) {
        navigateState.via = `エラー: ${String((err as Error)?.message ?? err).slice(0, 80)}`;
    }
    return false;
}

const USER_SETTINGS_PATH = "modules/user_settings/core/native/openUserSettings.tsx";

/** Discord の設定画面（「あなた」の歯車から開くもの）を開く。開けたら true */
export function openDiscordSettings() {
    try {
        const mod = findByFilePath(USER_SETTINGS_PATH);
        const open = typeof mod?.openUserSettings === "function" ? mod.openUserSettings
            : typeof mod?.default === "function" ? mod.default
            : typeof mod === "function" ? mod : undefined;
        if (typeof open === "function") {
            open();
            navigateState.via = "openUserSettings";
            return true;
        }
        navigateState.via = `設定を開く仕組みが見つからない（${mod ? Object.keys(mod).slice(0, 6).join(",") : "ファイルなし"}）`;
    } catch (err) {
        navigateState.via = `設定: エラー: ${String((err as Error)?.message ?? err).slice(0, 80)}`;
    }
    return false;
}

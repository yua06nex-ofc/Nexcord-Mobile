/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord のチャンネル・DM・サーバーを開く。Discord 357 の iOS 版の modules/routing/transitionToGuild.tsx を使い、
// なければ ChannelActionCreators の selectChannel、それもなければ transitionTo を試す。

import { getSettings, saveSettingsQuietly } from "../api/settings";
import { byProps, find, findByFilePath, onModuleInitialized, requireModule, tracked } from "../metro";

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
/** 覚えた部品の番号を入れる設定のキー */
const LEARNED_KEY = "discordSettingsModule";
/** 設定画面らしい画面の名前（サーバー・チャンネルの設定は除く） */
const SETTINGS_ROUTE = /^(user_?)?settings(_?(screen|overview|navigator|root))?$/i;

export const settingsOpenState = {
    /** 試した順と結果 */
    tried: [] as string[],
    /** 画面の名前（いちばん上の段） */
    routes: [] as string[],
    learned: ""
};

function pickOpen(mod: any): ((...args: unknown[]) => unknown) | undefined {
    if (typeof mod?.openUserSettings === "function") return mod.openUserSettings;
    if (typeof mod?.default === "function") return mod.default;
    return typeof mod === "function" ? mod : undefined;
}

/** 前の起動で覚えた部品の番号。Discord が変わって部品の数が違えば使わない */
function learnedId(): unknown {
    const saved = getSettings()[LEARNED_KEY] as { id?: unknown; count?: number; } | undefined;
    if (!saved || saved.id == null || saved.count !== tracked.size) return undefined;
    return saved.id;
}

let watchingLearn = false;
/** 設定を開く部品が読み込まれたら番号を覚える（Discord の歯車から一度開くと、次からタブバーから直接開ける） */
export function learnSettingsModule() {
    if (watchingLearn) return;
    watchingLearn = true;
    onModuleInitialized(mod => {
        if (mod.filePath !== USER_SETTINGS_PATH) return;
        settingsOpenState.learned = `番号 ${String(mod.id)} を覚えた`;
        try {
            saveSettingsQuietly(s => { s[LEARNED_KEY] = { id: mod.id, count: tracked.size }; });
        } catch { }
    });
}

function fromLearned(): ((...args: unknown[]) => unknown) | undefined {
    const id = learnedId();
    if (id == null) return undefined;
    const exports = requireModule(id);
    // 違う部品だったら使わず、覚えた番号を消す
    if (tracked.get(id)?.filePath !== USER_SETTINGS_PATH) {
        saveSettingsQuietly(s => { delete s[LEARNED_KEY]; });
        settingsOpenState.tried.push(`覚えた番号 ${String(id)}：違う部品`);
        return undefined;
    }
    return pickOpen(exports);
}

/** Discord のいちばん外の画面の移り先（react-navigation）。いちばん上の段の画面の名前も記録する */
function rootNavigation(): any {
    const holder = find(byProps("getRootNavigationRef"));
    const ref = typeof holder?.getRootNavigationRef === "function" ? holder.getRootNavigationRef() : undefined;
    const nav = ref?.current ?? ref;
    if (!nav || typeof nav.navigate !== "function") return undefined;
    try {
        const state = typeof nav.getRootState === "function" ? nav.getRootState() : nav.getState?.();
        const names = Array.isArray(state?.routeNames) ? state.routeNames : [];
        settingsOpenState.routes = names.slice(0, 60).map(String);
    } catch { }
    return nav;
}

/** Discord の設定画面（「あなた」の歯車から開くもの）を開く。開けたら true */
export function openDiscordSettings() {
    settingsOpenState.tried = [];
    try {
        // 1. 部品がもう読み込まれていれば、それを使う
        let open = pickOpen(findByFilePath(USER_SETTINGS_PATH, false));
        if (open) settingsOpenState.tried.push("読み込み済みの部品");
        // 2. 前の起動で覚えた番号の部品
        if (!open) {
            open = fromLearned();
            if (open) settingsOpenState.tried.push("覚えた番号の部品");
        }
        if (open) {
            open();
            navigateState.via = "openUserSettings";
            return true;
        }
        // 3. いちばん外の画面の移り先から、設定画面の名前を探して移る
        const nav = rootNavigation();
        const route = settingsOpenState.routes.find(name => SETTINGS_ROUTE.test(name));
        if (nav && route) {
            nav.navigate(route);
            settingsOpenState.tried.push(`画面の名前 ${route}`);
            navigateState.via = `画面の名前 ${route}`;
            return true;
        }
        settingsOpenState.tried.push(nav ? "画面の名前に設定が見つからない" : "移り先が見つからない");
        navigateState.via = "設定を開く仕組みが見つからない";
    } catch (err) {
        navigateState.via = `設定: エラー: ${String((err as Error)?.message ?? err).slice(0, 80)}`;
    }
    return false;
}

export function settingsOpenReport() {
    return `試した ${settingsOpenState.tried.join(" → ") || "まだ"}・覚えた ${settingsOpenState.learned || (learnedId() != null ? "前の起動から" : "まだ")}・画面の名前 ${settingsOpenState.routes.join(",") || "まだ"}`;
}

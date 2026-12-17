/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * プロファイルの一覧の保存先。Windows 版は DataStore（IndexedDB）の NexcordProfiles_list に置く。
 * iOS 版は NSUserDefaults の "nexcord.profiles" に JSON の文字で置く（React Native の SettingsManager 経由）。
 * Nexcord の設定（nexcord.settings）とは分けて、設定を保存するたびにプロファイルまで書き直さないようにする。
 * 一覧は同期しない（Windows 版と同じ）。
 */

import { log } from "../../logger";
import { getNativeModule } from "../../native/modules";
import { type Profile, parseProfiles } from "./snapshot";

export const PROFILES_KEY = "nexcord.profiles";

interface SettingsManager {
    getConstants?(): { settings?: Record<string, unknown>; };
    setValues?(values: Record<string, unknown>): void;
}

let cache: Profile[] | undefined;
let where: "SettingsManager" | "memory" = "memory";

function manager() {
    return getNativeModule("SettingsManager")?.module as SettingsManager | undefined;
}

/** プロファイルの一覧（初回は保存先から読む） */
export function loadProfiles(): Profile[] {
    if (cache) return cache;
    cache = [];
    try {
        const sm = manager();
        if (typeof sm?.getConstants === "function") cache = parseProfiles(sm.getConstants().settings?.[PROFILES_KEY]);
        where = typeof sm?.setValues === "function" ? "SettingsManager" : "memory";
    } catch (err) {
        log("warn", "プロファイル: 保存先を開けませんでした", err);
    }
    return cache;
}

/** 一覧を保存する。この iPhone に残せたら true（残せないときは、この起動の間だけ持つ） */
export function saveProfiles(list: Profile[]) {
    loadProfiles();
    cache = list;
    if (where !== "SettingsManager") return false;
    try {
        manager()!.setValues!({ [PROFILES_KEY]: JSON.stringify(list) });
        return true;
    } catch (err) {
        log("error", "プロファイル: 保存できませんでした", err);
        return false;
    }
}

/** どこに保存しているか（診断用） */
export function profilesStorage() {
    loadProfiles();
    return where;
}

/** テスト用：読み込んだ一覧を捨てる */
export function resetProfilesForTesting() {
    cache = undefined;
    where = "memory";
}

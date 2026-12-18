/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の設定。iOS の NSUserDefaults に JSON 文字列として保存する
// （React Native の SettingsManager 経由。キーは nexcord.settings）。
// NexcordTweak も同じキーを読めるので、ネイティブ側の設定もここに置ける。

import { log } from "../logger";
import { getNativeModule } from "../native/modules";

export const SETTINGS_KEY = "nexcord.settings";

export interface PluginSettings {
    enabled?: boolean;
    [key: string]: unknown;
}

export interface Settings {
    plugins: Record<string, PluginSettings>;
    /** 新しい nexcord.js の最初の起動で診断を出すか */
    showDiagnosticsOnUpdate: boolean;
    /** 起動アニメーションを出すか（NexcordTweak の Startup.m が読む） */
    startupAnimation: boolean;
    /** Discord の設定の一覧に「Nexcord」を出すか */
    settingsEntry: boolean;
    [key: string]: unknown;
}

const DEFAULTS: Settings = {
    plugins: {},
    showDiagnosticsOnUpdate: true,
    startupAnimation: true,
    settingsEntry: true
};

interface SettingsManager {
    getConstants?(): { settings?: Record<string, unknown>; };
    setValues?(values: Record<string, unknown>): void;
}

function manager(): SettingsManager | undefined {
    return getNativeModule("SettingsManager")?.module as SettingsManager | undefined;
}

let current: Settings | undefined;
let storage: "SettingsManager" | "memory" = "memory";
const listeners = new Set<() => void>();

function parse(raw: unknown): Partial<Settings> {
    if (typeof raw !== "string" || !raw) return {};
    try {
        const value = JSON.parse(raw);
        return value && typeof value === "object" ? value : {};
    } catch {
        log("warn", "保存されていた設定を読めませんでした。初期値に戻します");
        return {};
    }
}

/** 設定を返す（初回は保存先から読む） */
export function getSettings(): Settings {
    if (current) return current;
    let saved: Partial<Settings> = {};
    try {
        const sm = manager();
        if (typeof sm?.getConstants === "function") {
            saved = parse(sm.getConstants().settings?.[SETTINGS_KEY]);
            storage = typeof sm.setValues === "function" ? "SettingsManager" : "memory";
        }
    } catch (err) {
        log("warn", "設定の保存先を開けませんでした", err);
    }
    current = { ...DEFAULTS, ...saved, plugins: { ...DEFAULTS.plugins, ...(saved.plugins ?? {}) } };
    return current;
}

export function settingsStorage() {
    getSettings();
    return storage;
}

/** 設定を書き換えて保存する */
export function updateSettings(change: (settings: Settings) => void) {
    const settings = getSettings();
    change(settings);
    save();
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

/**
 * 設定を書き換えて保存するが、変わったことを知らせない（テーマの付け直しなどを起こさない）。
 * エラーの記録を残すときに使う（エラーの途中で画面やテーマを動かさないように）
 */
export function saveSettingsQuietly(change: (settings: Settings) => void) {
    change(getSettings());
    save();
}

export function onSettingsChange(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function save() {
    if (storage !== "SettingsManager" || !current) return;
    try {
        manager()!.setValues!({ [SETTINGS_KEY]: JSON.stringify(current) });
    } catch (err) {
        log("error", "設定を保存できませんでした", err);
    }
}

export function pluginSettings(name: string): PluginSettings {
    return getSettings().plugins[name] ?? {};
}

/** テスト用：読み込んだ設定を捨てる */
export function resetSettingsForTesting() {
    current = undefined;
    storage = "memory";
    listeners.clear();
}

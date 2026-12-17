/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { log } from "../logger";
import type { PluginOptions } from "./options";

/**
 * Windows 版の definePlugin に形をそろえたプラグイン定義。
 * 設定定義とロジックを Windows 版から写しやすくするため。
 * パッチは正規表現での書き換えではなく、モジュールを探して関数を差し替える方式で書く。
 */
export interface PluginDef {
    name: string;
    description: string;
    /** 既定で有効にするか */
    enabledByDefault?: boolean;
    /** Discord の利用規約上リスクが高い機能。HighRisk タブで警告を出す */
    highRisk?: boolean;
    /** 設定項目（definePluginSettings で作る） */
    settings?: PluginOptions<any>;
    /** Windows 版にあって iOS 版では使えない部分の説明 */
    note?: string;
    /** プラグインのページに出す画面（オンのときだけ。Mirei AI など） */
    Page?: () => unknown;
    start?(): void;
    stop?(): void;
}

export function definePlugin<T extends PluginDef>(def: T): T {
    def.settings?.bind(def.name);
    return def;
}

const running = new Set<string>();

export function startPlugin(plugin: PluginDef) {
    if (running.has(plugin.name)) return true;
    try {
        plugin.start?.();
        running.add(plugin.name);
        return true;
    } catch (err) {
        log("error", `プラグイン ${plugin.name} の開始に失敗しました`, err);
        return false;
    }
}

export function stopPlugin(plugin: PluginDef) {
    if (!running.has(plugin.name)) return true;
    try {
        plugin.stop?.();
        running.delete(plugin.name);
        return true;
    } catch (err) {
        log("error", `プラグイン ${plugin.name} の停止に失敗しました`, err);
        return false;
    }
}

export function isRunning(name: string) {
    return running.has(name);
}

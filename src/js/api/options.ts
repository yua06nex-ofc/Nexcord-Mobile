/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// プラグインの設定項目。Windows 版の definePluginSettings に形を似せた。
// 値は nexcord.settings の plugins[プラグイン名] に保存する（enabled と同じ場所）。

import { getSettings, updateSettings } from "./settings";

interface OptionBase<T> {
    label: string;
    description?: string;
    default: T;
}

export type OptionDef =
    | ({ type: "boolean"; } & OptionBase<boolean>)
    | ({ type: "string"; placeholder?: string; multiline?: boolean; /** API キーなど。入力中は伏せ字にする */ secret?: boolean; } & OptionBase<string>)
    | ({ type: "number"; min?: number; max?: number; } & OptionBase<number>)
    | ({ type: "select"; options: { label: string; value: string; }[]; } & OptionBase<string>);

export type OptionDefs = Record<string, OptionDef>;
type ValueOf<D extends OptionDef> = D["type"] extends "boolean" ? boolean : D["type"] extends "number" ? number : string;
export type OptionStore<D extends OptionDefs> = { [K in keyof D]: ValueOf<D[K]> };

export interface PluginOptions<D extends OptionDefs = OptionDefs> {
    defs: D;
    /** 読むといまの値、書くと保存する */
    store: OptionStore<D>;
    /** 設定画面から使う：名前を結びつける */
    bind(pluginName: string): void;
}

export function definePluginSettings<D extends OptionDefs>(defs: D): PluginOptions<D> {
    let name = "";
    const store = {} as OptionStore<D>;
    for (const key of Object.keys(defs) as (keyof D & string)[]) {
        Object.defineProperty(store, key, {
            enumerable: true,
            get() {
                const saved = name ? getSettings().plugins[name]?.[key] : undefined;
                const def = defs[key];
                if (def.type === "boolean") return typeof saved === "boolean" ? saved : def.default;
                if (def.type === "number") return typeof saved === "number" && Number.isFinite(saved) ? saved : def.default;
                if (def.type === "select") return def.options.some(o => o.value === saved) ? saved : def.default;
                return typeof saved === "string" ? saved : def.default;
            },
            set(value: unknown) {
                if (!name) return;
                updateSettings(s => { s.plugins[name] = { ...s.plugins[name], [key]: value }; });
            }
        });
    }
    return { defs, store, bind(pluginName) { name = pluginName; } };
}

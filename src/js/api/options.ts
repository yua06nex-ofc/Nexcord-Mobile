/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// プラグインの設定項目。Windows 版の definePluginSettings（OptionType）と同じ種類をそろえた。
//   boolean / string / number / select / slider（目盛り付き）/ component（自由な画面）
//   共通：hidden（画面に出さない）、onChange（変えたとき）、isValid（入力の確かめ）、
//         restartNeeded（Discord の再起動で反映）、disabled（使えないときは灰色）
// 値は nexcord.settings の plugins[プラグイン名] に保存する（enabled と同じ場所）。

import { getSettings, updateSettings } from "./settings";

interface Common<T> {
    label: string;
    description?: string;
    /** 画面に出さない（ほかの項目の画面が使う値など） */
    hidden?: boolean;
    /** 値を変えた直後に呼ぶ */
    onChange?(value: T): void;
    /** true なら正しい。文字を返すと、その文を出して保存しない */
    isValid?(value: T): true | string;
    /** Discord を再起動しないと反映されない */
    restartNeeded?: boolean;
    /** true の間は灰色にして変えられないようにする */
    disabled?(): boolean;
}

interface OptionBase<T> extends Common<T> {
    default: T;
}

export type OptionDef =
    | ({ type: "boolean"; } & OptionBase<boolean>)
    | ({ type: "string"; placeholder?: string; multiline?: boolean; /** API キーなど。入力中は伏せ字にする */ secret?: boolean; } & OptionBase<string>)
    | ({ type: "number"; min?: number; max?: number; placeholder?: string; } & OptionBase<number>)
    | ({ type: "select"; options: { label: string; value: string; }[]; } & OptionBase<string>)
    | ({ type: "slider"; /** 目盛り（小さい順）。最初と最後が範囲になる */ markers: number[]; /** 目盛りの値だけにする */ stickToMarkers?: boolean; /** 細かく動かすときの幅（初期値 1） */ step?: number; unit?: string; } & OptionBase<number>)
    | ({ type: "component"; /** 設定の画面にそのまま出す部品 */ component: () => unknown; } & Omit<Common<never>, "onChange" | "isValid">);

export type OptionDefs = Record<string, OptionDef>;
type ValueOf<D extends OptionDef> = D["type"] extends "boolean" ? boolean : D["type"] extends "number" | "slider" ? number : string;
type ValueKeys<D extends OptionDefs> = { [K in keyof D]: D[K]["type"] extends "component" ? never : K }[keyof D];
export type OptionStore<D extends OptionDefs> = { [K in ValueKeys<D>]: ValueOf<D[K]> };

export interface PluginOptions<D extends OptionDefs = OptionDefs> {
    defs: D;
    /** 読むといまの値、書くと保存する */
    store: OptionStore<D>;
    /** 設定画面から使う：名前を結びつける */
    bind(pluginName: string): void;
}

/** 目盛り付きの値を、範囲（と目盛り）に収める */
export function clampSlider(def: { markers: number[]; stickToMarkers?: boolean; }, value: number) {
    const min = def.markers[0], max = def.markers[def.markers.length - 1];
    const n = Math.min(max, Math.max(min, value));
    if (!def.stickToMarkers) return n;
    return def.markers.reduce((best, m) => Math.abs(m - n) < Math.abs(best - n) ? m : best, def.markers[0]);
}

/** 保存されていた値を、定義に合う形で読む（合わなければ初期値） */
export function readOption(def: OptionDef, saved: unknown): unknown {
    switch (def.type) {
        case "component": return undefined;
        case "boolean": return typeof saved === "boolean" ? saved : def.default;
        case "number": return typeof saved === "number" && Number.isFinite(saved) ? saved : def.default;
        case "slider": return typeof saved === "number" && Number.isFinite(saved) ? clampSlider(def, saved) : def.default;
        case "select": return def.options.some(o => o.value === saved) ? saved : def.default;
        default: return typeof saved === "string" ? saved : def.default;
    }
}

export function definePluginSettings<D extends OptionDefs>(defs: D): PluginOptions<D> {
    let name = "";
    const store = {} as OptionStore<D>;
    const pluginName = () => name;
    for (const key of Object.keys(defs) as (keyof D & string)[]) {
        const def = defs[key];
        if (def.type !== "component") defineOption(store, key, def, pluginName);
    }
    return { defs, store, bind(pluginName) { name = pluginName; } };
}

/**
 * 設定の 1 項目を store に付ける。get・set はループの中で作らない
 * （Hermes では、どの項目もループの最後の項目を読み書きしてしまうため。api/patcher.ts を参照）
 */
function defineOption(store: object, key: string, def: OptionDef, pluginName: () => string) {
    Object.defineProperty(store, key, {
        enumerable: true,
        get() {
            const name = pluginName();
            return readOption(def, name ? getSettings().plugins[name]?.[key] : undefined);
        },
        set(value: unknown) {
            const name = pluginName();
            if (!name) return;
            updateSettings(s => { s.plugins[name] = { ...s.plugins[name], [key]: value }; });
        }
    });
}

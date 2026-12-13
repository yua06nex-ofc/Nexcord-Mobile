/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の設定画面（「設定」タブの一覧）に「Nexcord」の項目を足す。
// Discord の iOS 版の設定は、項目ごとの定義を集めた SETTING_RENDERER_CONFIG（キー → 定義）と、
// 一覧の画面（SettingsOverviewScreen）が持つ sections（見出し → キーの並び）で組まれている。
//   1. SETTING_RENDERER_CONFIG に NEXCORD の定義を足す（押すと Nexcord の設定画面へ移る）
//   2. SettingsOverviewScreen が返す画面の中の sections に「Nexcord」の見出しを足す
// 定義の形は Discord の版で変わりうるので、既存の項目を見本にして合わせる。
// 形が読めなかったときは何も足さず、診断に様子を残す（復旧メニューからはいつでも開ける）。

import { after } from "../api/patcher";
import { getSettings } from "../api/settings";
import { log } from "../logger";
import { byProps, nameOf, onModuleInitialized, waitFor, waitForFilePath } from "../metro";
import { NEXCORD_ICON_URI } from "./icon";
import { getBoundary } from "./overlay";
import { getReactNative, h } from "./react";
import { SettingsPanel } from "./SettingsPanel";

export const ROUTE_KEY = "NEXCORD";
const TITLE = "Nexcord";
const OVERVIEW_PATH = "modules/user_settings/overview/native/SettingsOverviewScreen.tsx";
const CONFIG_PATH = "modules/user_settings/core/native/SettingsRendererConfig.tsx";
/** 中身を診断に残す、設定画面まわりのファイル */
const PROBE_PATHS = /^modules\/(settings\/native\/|user_settings\/(core|overview|defs)\/native\/)/;

/** 診断用 */
export const entryState = {
    config: "未発見",
    sample: "",
    overview: "未発見",
    inserted: false,
    outline: "",
    /** 一覧の画面に渡される node の中身と、既存の項目の parent（診断用） */
    node: "",
    parents: "",
    /** 設定画面まわりのモジュールの export（初期化されたときに記録する） */
    modules: [] as string[]
};

function NexcordIcon(props: { size?: unknown; }) {
    const { Image } = getReactNative();
    const size = typeof props?.size === "number" ? props.size : 24;
    if (!Image) return null;
    return <Image source={{ uri: NEXCORD_ICON_URI }} style={{ width: size, height: size, borderRadius: size / 4 }} />;
}

function NexcordSettingsScreen() {
    return h(getBoundary(), null, <SettingsPanel embedded />);
}

function isObject(value: unknown): value is Record<string, any> {
    return !!value && typeof value === "object";
}

/** 既存の項目から、ほかの画面へ移る種類の定義を 1 つ選ぶ */
function pickSample(config: Record<string, any>) {
    let fallback: Record<string, any> | undefined;
    for (const value of Object.values(config)) {
        if (!isObject(value)) continue;
        if (isObject(value.screen) && typeof value.screen.route === "string" && typeof value.screen.getComponent === "function") return value;
        if (!fallback && value.type === "route") fallback = value;
    }
    return fallback;
}

function describeEntry(entry: Record<string, any>) {
    return Object.keys(entry).map(k => {
        const v = entry[k];
        if (k === "screen" && isObject(v)) return `screen{${Object.keys(v).join(",")}}`;
        return `${k}:${typeof v === "string" ? JSON.stringify(v).slice(0, 20) : typeof v}`;
    }).join(" ");
}

export function buildEntry(sample: Record<string, any> | undefined) {
    const entry: Record<string, any> = {
        type: sample?.type ?? "route",
        title: typeof sample?.title === "string" ? TITLE : () => TITLE,
        IconComponent: NexcordIcon,
        screen: { route: ROUTE_KEY, getComponent: () => NexcordSettingsScreen }
    };
    if (sample) {
        if ("parent" in sample) entry.parent = null;
        if ("useTitle" in sample) entry.useTitle = () => TITLE;
        if ("icon" in sample && !("IconComponent" in sample)) entry.icon = { uri: NEXCORD_ICON_URI };
        if ("usePredicate" in sample) entry.usePredicate = () => true;
        if ("withArrow" in sample) entry.withArrow = true;
    }
    return entry;
}

/** 1. SETTING_RENDERER_CONFIG に定義を足す */
export function addRendererConfig(exports: any) {
    const config = exports?.SETTING_RENDERER_CONFIG;
    if (!isObject(config)) {
        entryState.config = `形が違う（${typeof config}）`;
        return false;
    }
    if (config[ROUTE_KEY]) {
        entryState.config = "追加済み";
        return true;
    }
    const sample = pickSample(config);
    if (sample) entryState.sample = describeEntry(sample);
    const entry = buildEntry(sample);
    // 一覧のいちばん上の項目（アイコン付き）と同じ親にする。親から一覧が組まれる作りなら、これで並ぶ
    const top = config.ACCOUNT ?? Object.values(config).find((v: any) => isObject(v) && v.IconComponent && v.type === "route");
    if (isObject(top) && "parent" in top) entry.parent = top.parent;
    entryState.parents = ["ACCOUNT", "ACCOUNT_USERNAME", "DEVICES", "CLIPS"].filter(k => config[k])
        .map(k => `${k}.parent=${describeDeep(config[k].parent, 2)}`).join(" / ");
    configRef = config;
    try {
        config[ROUTE_KEY] = entry;
    } catch { }
    if (config[ROUTE_KEY] !== entry) {
        // 凍結されている、または読むたびに作り直されるときは、足した写しを返すようにする
        try {
            const original = exports.SETTING_RENDERER_CONFIG;
            const merged = { ...original, [ROUTE_KEY]: entry };
            Object.defineProperty(exports, "SETTING_RENDERER_CONFIG", { configurable: true, enumerable: true, get: () => merged });
        } catch { }
    }
    const ok = exports.SETTING_RENDERER_CONFIG?.[ROUTE_KEY] === entry;
    entryState.config = ok ? (sample ? "追加済み" : "追加済み（見本なし）") : "追加できず";
    log(ok ? "info" : "warn", `Discord の設定に Nexcord の項目を${ok ? "足しました" : "足せませんでした"}`);
    return ok;
}

let configRef: Record<string, any> | undefined;

/** 診断用：値の中身を浅く書き出す */
export function describeDeep(value: unknown, depth = 2): string {
    if (value === null) return "null";
    if (typeof value === "string") return JSON.stringify(value).slice(0, 40);
    if (typeof value === "function") return `fn:${value.name || "?"}`;
    if (Array.isArray(value)) return `[${value.length}| ${value.slice(0, 3).map(v => describeDeep(v, depth - 1)).join(", ")}]`;
    if (isObject(value)) {
        if (depth <= 0) return "{…}";
        if ("$$typeof" in value) return `<${nameOf((value as any).type) ?? "?"}>`;
        return "{" + Object.keys(value).slice(0, 15).map(k => `${k}:${describeDeep(value[k], depth - 1)}`).join(", ") + "}";
    }
    return String(value);
}

/** 設定の項目のキーが並んだ配列か */
function isKeyList(value: unknown) {
    return Array.isArray(value) && value.length > 0 && value.every(v => typeof v === "string")
        && (!configRef || value.some(v => v in configRef!));
}

/** 見出しの配列（[{ 見出し, 項目のキーの配列 }, …]）か */
function isSectionArray(value: unknown): value is Record<string, any>[] {
    return Array.isArray(value) && value.length > 0 && value.every(isObject)
        && value.some(section => Object.values(section).some(isKeyList));
}

/** 既存の見出しをまねて「Nexcord」の見出しを作り、先頭に入れる。入れた配列（または同じ配列）を返す */
function addSectionTo(sections: Record<string, any>[]) {
    if (sections.some(sectionHasKey)) return sections;
    const sample = sections.find(section => Object.values(section).some(isKeyList))!;
    const section: Record<string, any> = {};
    for (const [key, value] of Object.entries(sample)) {
        if (isKeyList(value)) section[key] = [ROUTE_KEY];
        else if (typeof value === "string") section[key] = /label|title|header|name/i.test(key) ? TITLE : "nexcord";
        else if (typeof value === "function" && /title|label|header|name/i.test(key)) section[key] = () => TITLE;
        else if (typeof value === "function" && /predicate|visible|enabled/i.test(key)) section[key] = () => true;
        else if (typeof value === "boolean" || typeof value === "number") section[key] = value;
    }
    entryState.overview = "表示中";
    entryState.inserted = true;
    try {
        sections.unshift(section);
        return sections;
    } catch {
        return [section, ...sections];
    }
}

const WRAPPED = Symbol.for("nexcord.settingsEntry.wrapped");

/**
 * 一覧の画面に渡される node（設定の木の節）から、見出しの配列を探して「Nexcord」を足す。
 * 配列がそのまま入っていればそこへ、見出しを返す関数（useSections など）なら戻り値へ足す。
 */
export function injectIntoNode(node: unknown, depth = 3): boolean {
    if (typeof node === "string" && configRef?.[node]) node = configRef[node];
    if (!isObject(node) || depth < 0) return false;
    for (const key of Object.keys(node)) {
        const value = node[key];
        if (isSectionArray(value)) {
            const result = addSectionTo(value);
            if (result !== value) { try { node[key] = result; } catch { } }
            return true;
        }
    }
    let wrapped = false;
    for (const key of Object.keys(node)) {
        const value = node[key];
        if (typeof value !== "function" || !/section|children|items|settings|rows/i.test(key)) continue;
        if (value[WRAPPED]) { wrapped = true; continue; }
        const replacement = function (this: unknown, ...args: unknown[]) {
            const result = value.apply(this, args);
            try {
                return isSectionArray(result) ? addSectionTo(result) : result;
            } catch {
                return result;
            }
        };
        Object.defineProperty(replacement, WRAPPED, { value: true });
        try {
            node[key] = replacement;
            wrapped = node[key] === replacement || wrapped;
        } catch { }
    }
    if (wrapped) return true;
    for (const key of Object.keys(node)) {
        if (isObject(node[key]) && !("$$typeof" in node[key]) && injectIntoNode(node[key], depth - 1)) return true;
    }
    return false;
}

interface Node { type?: unknown; props?: Record<string, any>; }

/** React の要素の木から、条件に合う要素を探す（コンポーネントの中までは入らない） */
export function findInTree(root: unknown, match: (node: Node) => boolean, limit = 3000): Node | undefined {
    const stack: unknown[] = [root];
    let seen = 0;
    while (stack.length && seen++ < limit) {
        const node = stack.pop();
        if (Array.isArray(node)) {
            for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
            continue;
        }
        if (!isObject(node)) continue;
        if (match(node as Node)) return node as Node;
        const props = (node as Node).props;
        if (isObject(props)) {
            for (const key of Object.keys(props)) {
                const value = props[key];
                if (key === "children" || isObject(value) && ("props" in value || Array.isArray(value))) stack.push(value);
            }
        }
    }
    return undefined;
}

/** 診断用：要素の木のあらまし */
export function outlineTree(root: unknown, depth = 4): string {
    const parts: string[] = [];
    const walk = (node: unknown, d: number) => {
        if (parts.length > 40 || d > depth) return;
        if (Array.isArray(node)) return node.slice(0, 6).forEach(n => walk(n, d));
        if (!isObject(node) || !("props" in node)) return;
        const props = (node as Node).props ?? {};
        parts.push(`${"  ".repeat(d)}${nameOf((node as Node).type) ?? String((node as Node).type).slice(0, 30)} [${Object.keys(props).slice(0, 12).join(",")}]`);
        walk(props.children, d + 1);
    };
    walk(root, 0);
    return parts.join("\n");
}

function sectionHasKey(section: unknown) {
    if (!isObject(section)) return false;
    return Object.values(section).some(v => Array.isArray(v) && v.includes(ROUTE_KEY));
}

/** 2. 一覧の画面の sections に見出しを足す */
export function insertSection(tree: unknown) {
    if (!entryState.config.startsWith("追加済み") || !getSettings().settingsEntry) return;
    if (!entryState.outline) entryState.outline = outlineTree(tree);

    // Discord 357：SearchableSettingsList に設定の木の節（node）を渡す作り
    const nodeHolder = findInTree(tree, node => node.props?.node != null);
    if (nodeHolder) {
        const node = nodeHolder.props!.node;
        if (!entryState.node) entryState.node = describeDeep(typeof node === "string" ? configRef?.[node] ?? node : node, 3);
        if (!injectIntoNode(node) && !entryState.inserted) entryState.overview = "node の中に見出しが見つからない";
        else if (!entryState.inserted) entryState.overview = "見出しの関数を包んだ（まだ呼ばれていない）";
        return;
    }

    const holder = findInTree(tree, node => Array.isArray(node.props?.sections));
    if (!holder) {
        entryState.overview = "sections が見つからない";
        return;
    }
    const sections: any[] = holder.props!.sections;
    if (sections.some(sectionHasKey)) return;

    // 見出しと項目の並びの名前は、既存の見出しに合わせる
    const sample = sections.find(isObject);
    const listKey = sample && Object.keys(sample).find(k => Array.isArray(sample[k]));
    if (!sample || !listKey || sample[listKey].some((item: unknown) => typeof item !== "string")) {
        entryState.overview = "見出しの形が違う：" + (sample ? describeEntry(sample) : "sections が空");
        return;
    }
    const labelKey = ["label", "title", "header"].find(k => typeof sample[k] === "string") ?? "label";
    const section = { [labelKey]: TITLE, [listKey]: [ROUTE_KEY] };
    try {
        sections.unshift(section);
    } catch {
        holder.props!.sections = [section, ...sections];
    }
    entryState.overview = "表示中";
    entryState.inserted = true;
}

function patchOverview(exports: any) {
    if (entryState.overview !== "未発見") return;
    const target = typeof exports?.default === "function" ? [exports, "default"]
        : typeof exports?.default?.type === "function" ? [exports.default, "type"]
        : typeof exports?.default?.render === "function" ? [exports.default, "render"]
        : undefined;
    if (!target) {
        entryState.overview = "画面の形が違う";
        return;
    }
    try {
        after(target[0], target[1] as string, (_args, tree) => { insertSection(tree); });
        entryState.overview = "差し替え済み（まだ開いていない）";
    } catch (err) {
        entryState.overview = "差し替えできず";
        log("warn", "Discord の設定の一覧を差し替えられませんでした", err);
    }
}

/** Discord の設定に Nexcord の入口を作る。Discord の JS より先（Metro の横取りの直後）に呼ぶ */
/** オブジェクトの持ち物（自分のものと、クラスのメソッド）の名前 */
function memberNames(value: any) {
    const names = new Set<string>(Object.keys(value));
    let proto = Object.getPrototypeOf(value);
    for (let depth = 0; proto && proto !== Object.prototype && depth < 3; depth++, proto = Object.getPrototypeOf(proto)) {
        for (const name of Object.getOwnPropertyNames(proto)) if (name !== "constructor") names.add(name + "()");
    }
    return [...names];
}

function describeExports(exports: any) {
    if (!isObject(exports) && typeof exports !== "function") return typeof exports;
    const keys = Object.keys(exports).slice(0, 25);
    let text = `[${keys.map(k => `${k}:${nameOf(exports[k]) ?? typeof exports[k]}`).join(",")}]`;
    // default がオブジェクト（シングルトンのクラスなど）なら、中も 1 段だけ見る
    if (isObject(exports.default) && !("props" in exports.default)) {
        text += ` default{${memberNames(exports.default).slice(0, 30).join(",")}}`;
    }
    return text;
}

/** 診断用：設定画面まわりのモジュールの中身を、初期化されたときに記録する */
function recordModule(path: string, exports: any) {
    if (entryState.modules.length >= 80) return;
    let line = `${path.replace(/^modules\//, "")} → ${describeExports(exports)}`;
    // 種類の一覧（NodeType など）は値も残す
    for (const key of ["NodeType", "ListItemType"]) {
        if (isObject(exports?.[key])) line += `\n      ${key}=${JSON.stringify(exports[key]).slice(0, 300)}`;
    }
    entryState.modules.push(line);
}

export function installSettingsEntry() {
    let configDone = false;
    const onConfig = (exports: any) => {
        if (configDone) return;
        configDone = true;
        try {
            addRendererConfig(exports);
        } catch (err) {
            entryState.config = "エラー";
            log("error", "Discord の設定に Nexcord の項目を足せませんでした", err);
        }
    };
    // 定義はパスで探す。取れなければ名前で（Proxy は metro 側で外している）
    waitForFilePath(CONFIG_PATH, exports => { if (exports?.SETTING_RENDERER_CONFIG) onConfig(exports); });
    waitFor(byProps("SETTING_RENDERER_CONFIG"), onConfig);

    const offProbe = onModuleInitialized(mod => {
        if (!mod.filePath || !PROBE_PATHS.test(mod.filePath)) return;
        try { recordModule(mod.filePath, mod.publicModule?.exports); } catch { }
        if (entryState.modules.length >= 80) offProbe();
    });

    // 一覧の画面は、パス（取れれば）か関数の名前で見つける
    let offName = () => { };
    const offPath = waitForFilePath(OVERVIEW_PATH, exports => { offName(); patchOverview(exports); });
    if (entryState.overview !== "未発見") return;
    offName = onModuleInitialized(mod => {
        const exports: any = mod.publicModule?.exports;
        if (nameOf(exports?.default) !== "SettingsOverviewScreen") return;
        offName();
        offPath();
        patchOverview(exports);
    });
}

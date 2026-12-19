/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の設定画面（「設定」タブの一覧）に「Nexcord」の項目を足す。
// Discord の iOS 版の設定は、項目ごとの定義を集めた SETTING_RENDERER_CONFIG（キー → 定義）と、
// 一覧の画面（SettingsOverviewScreen）が持つ sections（見出し → キーの並び）で組まれている。
//   1. SETTING_RENDERER_CONFIG に NEXCORD の定義を足す（押すと Nexcord の設定画面へ移る）
//   2. SettingsOverviewScreen が返す画面の中の sections に「Nexcord」の見出しを足す
// 定義の形は Discord の版で変わりうるので、既存の項目を見本にして合わせる。
// 形が読めなかったときは何も足さず、診断に様子を残す（復旧メニューからはいつでも開ける）。
//
// 並び・名前・絵は、Nexcord の設定画面（SettingsPanel）の分け方と同じにする：
//   「Nexcord」の見出し … Nexcord（ホーム）・カスタマイズ・ストア・Mirei AI（よく使うもの）
//   「開発者設定」の見出し → 「困ったとき（Nexcord）」… 再読み込み・診断・復旧メニュー・版

import { after } from "../api/patcher";
import { getSettings } from "../api/settings";
import { describeDeep, describeExports, isObject } from "../lib/describe";
import { log } from "../logger";
import { byProps, nameOf, onModuleInitialized, waitFor, waitForFilePath } from "../metro";
import { NEXCORD_ICON_URI } from "./icon";
import { getBoundary } from "./overlay";
import { getReactNative, h } from "./react";
import { sendTweakCommand, tweakSupports } from "../native/commands";
import { plugins } from "../plugins";
import { Glyph, type GlyphName } from "./controls";
import { MIREI_PLUGIN, panelActions, SettingsPanel, STORE_PAGE, THEME_PAGE } from "./SettingsPanel";
import { reloadDiscord } from "./ThemeSection";

declare const NEXCORD_VERSION: string;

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
    modules: [] as string[],
    /** 「開発者設定」の見出しを Nexcord の項目に置き換えたか */
    dev: "まだ",
    /** 「Nexcord」の見出しに並べられた項目のキー */
    shortcuts: ""
};

/** 「開発者設定」の代わりに出す見出しの名前（Nexcord の設定画面の「困ったとき」と同じ） */
export const HELP_TITLE = "困ったとき（Nexcord）";

/** 単色の絵を、Discord の一覧の IconComponent の形にする（同じ絵には同じ部品を返す） */
const glyphIcons: Partial<Record<GlyphName, (props: { size?: unknown; color?: unknown; }) => unknown>> = {};
function glyphIcon(name: GlyphName) {
    return glyphIcons[name] ??= (props: { size?: unknown; color?: unknown; }) =>
        h(Glyph, { name, size: typeof props?.size === "number" ? props.size : 22, color: props?.color });
}

interface Shortcut { key: string; title: string; page?: string; Icon: (props: { size?: unknown; }) => unknown; }

/** 「Nexcord」の見出しに並べる項目（Nexcord の設定画面のホームの「よく使うもの」と同じ順） */
function shortcuts(): Shortcut[] {
    const list: Shortcut[] = [
        { key: ROUTE_KEY, title: TITLE, Icon: NexcordIcon },
        { key: "NEXCORD_THEME", title: "カスタマイズ", page: THEME_PAGE, Icon: glyphIcon("theme") },
        { key: "NEXCORD_STORE", title: "ストア", page: STORE_PAGE, Icon: glyphIcon("store") }
    ];
    if (plugins.some(p => p.name === MIREI_PLUGIN)) list.push({ key: "NEXCORD_MIREI", title: "Mirei AI", page: MIREI_PLUGIN, Icon: glyphIcon("sparkle") });
    return list;
}
/** SETTING_RENDERER_CONFIG に足せた、「Nexcord」の見出しの項目のキー */
let shortcutKeys: string[] = [ROUTE_KEY];

// ---- 「開発者設定」の見出しを Nexcord の項目に置き換える ----

const DEV_LABEL = /開発者|developer/i;
/** SETTING_RENDERER_CONFIG に足せた、開発者設定の代わりの項目のキー */
let devKeys: string[] = [];

/** 「困ったとき」の項目。並びと名前は Nexcord の設定画面の「困ったとき」「情報」と同じ */
function devEntries(): Record<string, Record<string, any>> {
    const native = (globalThis as { __NEXCORD_NATIVE__?: Record<string, unknown>; }).__NEXCORD_NATIVE__;
    const item = (icon: GlyphName) => ({ parent: null, IconComponent: glyphIcon(icon) });
    const entries: Record<string, Record<string, any>> = {
        NEXCORD_RESTART: { ...item("reload"), type: "pressable", useTitle: () => "Discord を再読み込み", withArrow: true, onPress: () => { reloadDiscord(); } },
        NEXCORD_DIAGNOSTICS: { ...item("pulse"), type: "pressable", useTitle: () => "診断を表示", withArrow: true, onPress: () => panelActions.showDiagnostics?.() }
    };
    if (tweakSupports("menu")) {
        entries.NEXCORD_RECOVERY = { ...item("lifebuoy"), type: "pressable", useTitle: () => "復旧メニューを開く", withArrow: true, onPress: () => { sendTweakCommand("menu"); } };
    }
    entries.NEXCORD_VERSION = { ...item("info"), type: "static", useTitle: () => "Nexcord", useTrailing: () => NEXCORD_VERSION };
    entries.NEXCORD_TWEAK_VERSION = { ...item("info"), type: "static", useTitle: () => "NexcordTweak", useTrailing: () => String(native?.tweakVersion ?? "なし") };
    return entries;
}

/** 見出しの配列から「開発者設定」を探し、項目を Nexcord のものに置き換える */
export function replaceDevSection(sections: Record<string, any>[]) {
    if (!devKeys.length || !getSettings().settingsEntry) return;
    // 一度置き換えた見出しは名前が変わっているので、入れた項目でも見つける
    const index = sections.findIndex(section => isObject(section)
        && (Object.values(section).some(v => typeof v === "string" && DEV_LABEL.test(v))
            || Object.values(section).some(v => Array.isArray(v) && v.includes(devKeys[0])))
        && Object.values(section).some(isKeyList));
    if (index < 0) {
        if (entryState.dev === "まだ") entryState.dev = "開発者設定の見出しが見つからない";
        return;
    }
    const section = sections[index];
    const listKey = Object.keys(section).find(k => isKeyList(section[k]))!;
    if (section[listKey].includes(devKeys[0])) return;
    const original = section[listKey].join(",");
    // 見出しの名前も「困ったとき」にする（文字で持っているときだけ。フックの関数は呼ぶ数が変わると React が落ちるので触らない）
    const labelKeys = Object.keys(section).filter(k => typeof section[k] === "string" && DEV_LABEL.test(section[k]));
    try {
        section[listKey] = devKeys;
        for (const k of labelKeys) section[k] = HELP_TITLE;
    } catch { }
    if (section[listKey] !== devKeys) {
        const renamed: Record<string, any> = { ...section, [listKey]: devKeys };
        for (const k of labelKeys) renamed[k] = HELP_TITLE;
        try { sections[index] = renamed; } catch { }
    }
    entryState.dev = `置き換え済み（元: ${original}）`;
}

function NexcordIcon(props: { size?: unknown; }) {
    const { Image } = getReactNative();
    const size = typeof props?.size === "number" ? props.size : 24;
    if (!Image) return null;
    return <Image source={{ uri: NEXCORD_ICON_URI }} style={{ width: size, height: size, borderRadius: size / 4 }} />;
}

/** 項目ごとの画面（Nexcord の設定画面を、そのページを開いた状態で出す）。同じページには同じ部品を返す */
const screens: Record<string, () => unknown> = {};
function screenFor(page?: string) {
    return screens[page ?? ""] ??= function NexcordSettingsScreen() {
        return h(getBoundary(), null, <SettingsPanel embedded initialPage={page} />);
    };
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

export function buildEntry(sample: Record<string, any> | undefined, shortcut: Shortcut = { key: ROUTE_KEY, title: TITLE, Icon: NexcordIcon }) {
    const { key, title, page } = shortcut;
    const Screen = screenFor(page);
    const entry: Record<string, any> = {
        type: sample?.type ?? "route",
        title: typeof sample?.title === "string" ? title : () => title,
        IconComponent: shortcut.Icon,
        screen: { route: key, getComponent: () => Screen }
    };
    if (sample) {
        if ("parent" in sample) entry.parent = null;
        if ("useTitle" in sample) entry.useTitle = () => title;
        if ("icon" in sample && !("IconComponent" in sample) && key === ROUTE_KEY) entry.icon = { uri: NEXCORD_ICON_URI };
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
    // 一覧のいちばん上の項目（アイコン付き）と同じ親にする。親から一覧が組まれる作りなら、これで並ぶ
    const top = config.ACCOUNT ?? Object.values(config).find((v: any) => isObject(v) && v.IconComponent && v.type === "route");
    const routes: Record<string, Record<string, any>> = {};
    for (const shortcut of shortcuts()) {
        const built = buildEntry(sample, shortcut);
        if (isObject(top) && "parent" in top) built.parent = top.parent;
        routes[shortcut.key] = built;
    }
    const entry = routes[ROUTE_KEY];
    entryState.parents = ["ACCOUNT", "ACCOUNT_USERNAME", "DEVICES", "CLIPS"].filter(k => config[k])
        .map(k => `${k}.parent=${describeDeep(config[k].parent, 2)}`).join(" / ");
    configRef = config;
    const dev = devEntries();
    try {
        for (const [key, value] of Object.entries(routes)) config[key] = value;
        for (const [key, value] of Object.entries(dev)) config[key] = value;
    } catch { }
    if (config[ROUTE_KEY] !== entry) {
        // 凍結されている、または読むたびに作り直されるときは、足した写しを返すようにする
        try {
            const original = exports.SETTING_RENDERER_CONFIG;
            const merged = { ...original, ...dev, ...routes };
            Object.defineProperty(exports, "SETTING_RENDERER_CONFIG", { configurable: true, enumerable: true, get: () => merged });
        } catch { }
    }
    const ok = exports.SETTING_RENDERER_CONFIG?.[ROUTE_KEY] === entry;
    devKeys = Object.keys(dev).filter(key => exports.SETTING_RENDERER_CONFIG?.[key] === dev[key]);
    shortcutKeys = Object.keys(routes).filter(key => exports.SETTING_RENDERER_CONFIG?.[key] === routes[key]);
    entryState.shortcuts = shortcutKeys.join(",");
    entryState.config = ok ? (sample ? "追加済み" : "追加済み（見本なし）") : "追加できず";
    log(ok ? "info" : "warn", `Discord の設定に Nexcord の項目を${ok ? "足しました" : "足せませんでした"}`);
    return ok;
}

let configRef: Record<string, any> | undefined;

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
    try { replaceDevSection(sections); } catch { }
    if (sections.some(sectionHasKey)) return sections;
    const sample = sections.find(section => Object.values(section).some(isKeyList))!;
    const section: Record<string, any> = {};
    for (const [key, value] of Object.entries(sample)) {
        if (isKeyList(value)) section[key] = [...shortcutKeys];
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
/**
 * 項目の並びを返す関数を包み、Nexcord の項目を足す。包む関数はループの中で作らない
 * （Hermes では、どれもループの最後の関数を呼んでしまうため。api/patcher.ts を参照）
 */
function sectionsAdder(value: (...args: unknown[]) => unknown) {
    const replacement = function (this: unknown, ...args: unknown[]) {
        const result = value.apply(this, args);
        try {
            return isSectionArray(result) ? addSectionTo(result) : result;
        } catch {
            return result;
        }
    };
    Object.defineProperty(replacement, WRAPPED, { value: true });
    return replacement;
}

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
        const replacement = sectionsAdder(value);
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
    try { replaceDevSection(sections); } catch { }
    if (sections.some(sectionHasKey)) return;

    // 見出しと項目の並びの名前は、既存の見出しに合わせる
    const sample = sections.find(isObject);
    const listKey = sample && Object.keys(sample).find(k => Array.isArray(sample[k]));
    if (!sample || !listKey || sample[listKey].some((item: unknown) => typeof item !== "string")) {
        entryState.overview = "見出しの形が違う：" + (sample ? describeEntry(sample) : "sections が空");
        return;
    }
    const labelKey = ["label", "title", "header"].find(k => typeof sample[k] === "string") ?? "label";
    const section = { [labelKey]: TITLE, [listKey]: [...shortcutKeys] };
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

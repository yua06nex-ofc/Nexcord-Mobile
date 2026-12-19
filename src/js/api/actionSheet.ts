/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// メッセージを長押ししたときに出る Discord のメニュー（アクションシート）に、Nexcord の行を足す仕組み。
// Windows 版の ContextMenu API（メッセージの右クリックのメニュー）と MessagePopover（メッセージの横のボタン）の代わり。
//
// iOS 版 Discord（React Native）は、アクションシートを
//   openLazy(シートの部品を読み込む Promise, キー, props) と hideActionSheet(キー)
// を持つモジュールで開く。メッセージの長押しはキーが "MessageLongPressActionSheet" で、props.message にメッセージが入る。
// シートの部品は、初めて長押ししたときに読み込まれる。そのため、次の方法を重ねて試す（どれかで見つかればよい）。
//   1. openLazy を横取りして、読み込まれたシートの部品に行を足すパッチを当てる
//   2. 部品のファイルのパス（modules/messages/native/long_press/LongPressMessageActionSheet.tsx）で待つ
//   3. 部品の名前（MessageLongPressActionSheet など）で待つ
// 行は Discord の ActionSheetRow（.Group と .Icon を持つ）で作り、シートの最初の行のまとまり（ActionSheetRowGroup）の
// 後ろに、Nexcord のまとまりとして置く。Discord の中身が見つからなければ何もしない。
// 名前と引数の形は、Vendetta・Revenge・Kettu 系の公開プラグインを読んで確かめた（コードは写していない）。

import { log } from "../logger";
import { byProps, byStoreName, find, nameOf, waitFor, waitForFilePath, type Filter } from "../metro";
import { getReact } from "../ui/react";
import { after, before } from "./patcher";

export interface MessageActionDef {
    /** ほかと重ならない名前（行の key にも使う） */
    id: string;
    /** 行の文字。メッセージによって変えるときは関数にする */
    label: string | ((message: any, channel: any) => string);
    /** Discord のアイコンの名前（アセットの名前）。いくつか並べると、見つかった最初のものを使う。メッセージや設定によって変えるときは関数 */
    icon?: string | string[] | ((message: any, channel: any) => string | string[] | undefined);
    /** この行を出すかどうか（画像があるときだけ、など）。省くといつも出す */
    filter?(message: any, channel: any): boolean;
    /** 押したとき。Discord のメニューを閉じてから呼ぶ */
    onPress(message: any, channel: any): void;
}

/** 診断に出す状態 */
export const actionSheetState = {
    /** 使っていない / Discord の部品を待っています / 組み込み済み */
    status: "使っていない",
    /** メッセージの長押しのシートの部品を見つけて、パッチを当てたか */
    found: false,
    /** 見つけた方法（openLazy・ファイルのパス・部品の名前） */
    method: "なし",
    /** openLazy を持つモジュールを横取りできたか */
    openLazy: false,
    /** 行を足した回数 */
    rendered: 0,
    /** 行のまとまりが見つからず、足せなかった回数 */
    missed: 0,
    /** openLazy に来た最近のキー（どんなシートがあるか調べるため） */
    recentKeys: [] as string[],
    lastError: ""
};

/** メッセージの長押しのシートのキー */
const MESSAGE_SHEET_KEYS = ["MessageLongPressActionSheet", "LongPressMessageActionSheet"];
/** シートの部品のファイルのパス（Discord の版で変わることがあるので、いくつか並べる） */
const SHEET_PATHS = [
    "modules/messages/native/long_press/LongPressMessageActionSheet.tsx",
    "modules/messages/native/long_press/MessageLongPressActionSheet.tsx",
    "modules/action_sheet/native/components/MessageLongPressActionSheet.tsx"
];
/** シートの部品の名前 */
const SHEET_NAMES = ["MessageLongPressActionSheet", "LongPressMessageActionSheet"];

/** Nexcord のまとまりの key */
export const NEXCORD_GROUP_KEY = "nexcord-message-actions";
const MAX_DEPTH = 15;
/** 描画の奥の部品まで追う深さ（行のまとまりがシートの部品の中の部品にあるとき） */
const MAX_FOLLOW = 4;

const actions = new Map<string, MessageActionDef>();
const cleanups: (() => void)[] = [];
let installed = false;
let patched = new WeakMap<object, Set<string>>();
let sheetModule: any;
let currentKey = MESSAGE_SHEET_KEYS[0];
let pressDelay = 300;

/** メッセージを長押ししたときのメニューに行を足す。外すための関数を返す */
export function addMessageAction(def: MessageActionDef) {
    actions.set(def.id, def);
    try {
        install();
    } catch (err) {
        actionSheetState.lastError = String(err);
        log("error", "長押しメニューの仕組みを組み込めませんでした", err);
    }
    return () => {
        if (actions.get(def.id) !== def) return;
        actions.delete(def.id);
        if (!actions.size) uninstall();
    };
}

/** いま足している行の名前（診断用） */
export function messageActionIds() {
    return [...actions.keys()];
}

/** テスト用：押してから呼ぶまでの待ち時間 */
export function setPressDelayForTesting(ms: number) {
    pressDelay = ms;
}

/** テスト用：全部外して、最初の状態に戻す */
export function resetActionSheetForTesting() {
    actions.clear();
    uninstall();
    actionSheetState.recentKeys = [];
    actionSheetState.rendered = 0;
    actionSheetState.missed = 0;
    actionSheetState.lastError = "";
    rowParts = undefined;
    assetIds = null;
    lastSheet = null;
}

export function isMessageSheetKey(key: unknown): key is string {
    return typeof key === "string" && MESSAGE_SHEET_KEYS.some(k => key === k || key.endsWith(k));
}

function addMethod(method: string) {
    const list = actionSheetState.method === "なし" ? [] : actionSheetState.method.split("・");
    if (!list.includes(method)) list.push(method);
    actionSheetState.method = list.join("・");
}

function rememberKey(key: string) {
    const keys = actionSheetState.recentKeys.filter(k => k !== key);
    keys.unshift(key);
    actionSheetState.recentKeys = keys.slice(0, 8);
}

function install() {
    if (installed) return;
    installed = true;
    actionSheetState.status = "Discord の部品を待っています";

    // 1. openLazy を持つモジュール（シートを開く入口）
    cleanups.push(waitFor(byProps("openLazy", "hideActionSheet"), mod => {
        if (!installed) return;
        sheetModule = mod;
        try {
            cleanups.push(before(mod, "openLazy", onOpenLazy));
            actionSheetState.openLazy = true;
        } catch (err) {
            actionSheetState.lastError = `openLazy を横取りできません：${String(err)}`;
            log("warn", "長押しメニュー：openLazy を横取りできませんでした", err);
        }
    }));

    // 2. シートの部品のファイルのパス
    for (const path of SHEET_PATHS) {
        cleanups.push(waitForFilePath(path, exports => patchSheetModule(exports, "ファイルのパス")));
    }

    // 3. シートの部品の名前（exports.default の名前）
    const byDefaultName: Filter = m => SHEET_NAMES.includes(nameOf(m.default) ?? "");
    cleanups.push(waitFor(byDefaultName, exports => patchSheetModule(exports, "部品の名前")));
}

function uninstall() {
    installed = false;
    for (const off of cleanups.splice(0)) {
        try { off(); } catch { }
    }
    patched = new WeakMap();
    sheetModule = undefined;
    lastSheet = null;
    actionSheetState.status = "使っていない";
    actionSheetState.found = false;
    actionSheetState.openLazy = false;
    actionSheetState.method = "なし";
}

function onOpenLazy(args: any[]) {
    try {
        const [lazy, key, props] = args;
        if (typeof key === "string") rememberKey(key);
        if (!isMessageSheetKey(key) || !props) return;
        currentKey = key;
        if (lazy && typeof lazy.then === "function") {
            // Discord より先に then を付けるので、Discord が部品を使う前にパッチが当たる
            const next = lazy.then((mod: any) => { patchSheetModule(mod, "openLazy"); });
            next?.catch?.(() => { });
        } else if (lazy && (typeof lazy === "object" || typeof lazy === "function")) {
            patchSheetModule(lazy, "openLazy");
        }
    } catch (err) {
        actionSheetState.lastError = String(err);
    }
}

export interface RenderTarget { holder: any; key: string; }

/** 部品の描画の関数がある場所。memo（type）や forwardRef（render）で包まれていれば中をたどる */
export function renderTargetOf(owner: any, key = "default"): RenderTarget | null {
    let holder = owner;
    let prop = key;
    let current = owner?.[key];
    for (let i = 0; i < 5 && current && typeof current === "object"; i++) {
        const next = typeof current.type === "function" || typeof current.type === "object" ? "type"
            : typeof current.render === "function" ? "render" : null;
        if (!next) break;
        holder = current;
        prop = next;
        current = current[next];
    }
    return typeof current === "function" ? { holder, key: prop } : null;
}

function patchSheetModule(exports: any, method: string) {
    if (!installed || !exports) return;
    try {
        const target = renderTargetOf(exports, "default");
        if (!target) {
            actionSheetState.lastError = `${method}：シートの部品の形が違います`;
            return;
        }
        const keys = patched.get(target.holder) ?? new Set<string>();
        if (keys.has(target.key)) {
            addMethod(method);
            return;
        }
        // クラスの部品は呼び方が違うので触らない
        if (target.holder[target.key]?.prototype?.isReactComponent) {
            actionSheetState.lastError = `${method}：シートの部品がクラスです`;
            return;
        }
        cleanups.push(after(target.holder, target.key, (args, result) => {
            renderSheet(args[0], result);
            return undefined;
        }));
        keys.add(target.key);
        patched.set(target.holder, keys);
        actionSheetState.found = true;
        actionSheetState.status = "組み込み済み";
        addMethod(method);
    } catch (err) {
        actionSheetState.lastError = `${method}：${String(err)}`;
        log("warn", "長押しメニューの部品にパッチを当てられませんでした", err);
    }
}

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;

/** シートの props からメッセージとチャンネルを取り出す */
export function messageOfSheet(props: any): { message: any; channel: any; } | null {
    let message = props?.message;
    if (!message && props?.messageId && props?.channelId) {
        try { message = store("MessageStore")?.getMessage?.(props.channelId, props.messageId); } catch { }
    }
    if (!message || typeof message !== "object") return null;
    let channel = props?.channel;
    if (!channel) {
        const channelId = message.channel_id ?? message.channelId ?? props?.channelId;
        try { channel = channelId ? store("ChannelStore")?.getChannel?.(channelId) : undefined; } catch { }
    }
    return { message, channel };
}

/** いちばん最近描いたシートのメッセージ（奥の部品を描くときに使う。シートは一度にひとつしか出ない） */
let lastSheet: { message: any; channel: any; } | null = null;

function renderSheet(props: any, result: unknown) {
    if (!actions.size) return;
    const found = messageOfSheet(props);
    if (!found) return;
    lastSheet = found;
    visit(result, 0);
}

/** その段の描画に行を足す。行のまとまりが見つからなければ、奥の部品の描画を追う */
function visit(result: unknown, depth: number) {
    const sheet = lastSheet;
    if (!sheet) return;
    const group = findInTree(result, isRowGroup);
    if (group) {
        const parts = partsFor(group);
        const rows = buildRows(sheet.message, sheet.channel, parts);
        if (!rows.length) return;
        if (insertNexcordRows(result, rows, parts.Group)) actionSheetState.rendered++;
        else actionSheetState.missed++;
        return;
    }
    if (depth >= MAX_FOLLOW || !followRoot(result, depth)) actionSheetState.missed++;
}

const followed = new WeakMap<Function, Function>();
const wrappers = new WeakSet<Function>();

/**
 * 描画の結果のいちばん外の要素が関数の部品なら、その部品を包んで、描画した結果にも行を足す。
 * 包んだ関数は覚えておき、描画のたびに同じものを使う（React が別の部品と思わないように）。
 */
function followRoot(result: any, depth: number) {
    if (!isElement(result)) return false;
    const type = result.type;
    if (typeof type !== "function" || type.prototype?.isReactComponent) return false;
    if (wrappers.has(type)) return true;
    let wrapper = followed.get(type);
    if (!wrapper) {
        wrapper = function (this: unknown, ...args: unknown[]) {
            const inner = (type as (...a: unknown[]) => unknown).apply(this, args);
            try { visit(inner, depth + 1); } catch { }
            return inner;
        };
        Object.defineProperty(wrapper, "name", { value: type.name, configurable: true });
        (wrapper as { displayName?: string; }).displayName = (type as { displayName?: string; }).displayName ?? type.name;
        if ((type as { defaultProps?: unknown; }).defaultProps) (wrapper as { defaultProps?: unknown; }).defaultProps = (type as { defaultProps?: unknown; }).defaultProps;
        followed.set(type, wrapper);
        wrappers.add(wrapper);
    }
    try {
        result.type = wrapper;
        return true;
    } catch {
        return false;
    }
}

// ---- 描画の結果（React の要素の木）を調べる ----

function isElement(value: unknown): value is { type?: any; key?: unknown; props?: any; } {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function isRow(value: unknown) {
    if (!isElement(value) || !value.props) return false;
    const label = value.props.label;
    return (typeof label === "string" || isElement(label)) && typeof value.props.onPress === "function";
}

/** 行のまとまり（ActionSheetRowGroup）か。名前のない版のために、形でも見分ける */
export function isRowGroup(value: unknown): boolean {
    if (!isElement(value)) return false;
    if (value.key === NEXCORD_GROUP_KEY) return false;
    const name = nameOf(value.type);
    if (name === "ActionSheetRowGroup") return true;
    const children = value.props?.children;
    if (typeof value.props?.hasIcons !== "boolean" || !Array.isArray(children)) return false;
    const present = children.filter(Boolean);
    return present.length > 0 && present.every(isRow);
}

/** 木を深さ優先で探す */
export function findInTree(node: unknown, predicate: (el: any) => boolean, depth = 0): any {
    if (depth > MAX_DEPTH || !node || typeof node !== "object") return undefined;
    if (Array.isArray(node)) {
        for (const child of node) {
            const hit = findInTree(child, predicate, depth + 1);
            if (hit) return hit;
        }
        return undefined;
    }
    try {
        if (predicate(node)) return node;
    } catch { }
    return findInTree((node as { props?: any; }).props?.children, predicate, depth + 1);
}

/** target の直後に insert を置く。置けたら true */
function placeAfter(node: unknown, target: object, insert: object, depth = 0): boolean {
    if (depth > MAX_DEPTH || !node || typeof node !== "object") return false;
    if (Array.isArray(node)) {
        const index = node.indexOf(target);
        if (index !== -1) {
            node.splice(index + 1, 0, insert);
            return true;
        }
        return node.some(child => placeAfter(child, target, insert, depth + 1));
    }
    const props = (node as { props?: any; }).props;
    if (!props) return false;
    if (props.children === target) {
        props.children = [target, insert];
        return true;
    }
    return placeAfter(props.children, target, insert, depth + 1);
}

/**
 * 描画の結果に Nexcord の行を足す。足せたら true。
 * Group（ActionSheetRow.Group）があれば最初の行のまとまりの後ろに Nexcord のまとまりを置き、
 * なければ最初の行のまとまりの最後に行を足す。
 */
export function insertNexcordRows(result: unknown, rows: unknown[], Group?: unknown): boolean {
    if (!rows.length) return false;
    try {
        if (findInTree(result, el => el.key === NEXCORD_GROUP_KEY)) return true;
        const group = findInTree(result, isRowGroup);
        if (!group) return false;

        if (Group) {
            const hasIcons = rows.some(row => !!(row as { props?: { icon?: unknown; }; })?.props?.icon);
            const ours = getReact().createElement(Group, { key: NEXCORD_GROUP_KEY, hasIcons }, ...rows) as object;
            if (placeAfter(result, group, ours)) return true;
        }
        const children = group.props?.children;
        if (Array.isArray(children)) {
            if (children.some((c: any) => c?.key === (rows[0] as { key?: unknown; })?.key)) return true;
            children.push(...rows);
            return true;
        }
        if (children && typeof children === "object") {
            group.props.children = [children, ...rows];
            return true;
        }
    } catch (err) {
        actionSheetState.lastError = `行を足せません：${String(err)}`;
    }
    return false;
}

// ---- 行を作る ----

export interface RowParts { Row?: any; Group?: any; Icon?: any; }
let rowParts: RowParts | undefined;

/** Discord の ActionSheetRow（.Group と .Icon を持つ）を探す */
function getRowParts(): RowParts {
    // 長押しで初めて描くころには Discord の部品はそろっているので、見つからなくても覚えておく（毎回探さない）
    if (rowParts) return rowParts;
    const holder = find(byProps("ActionSheetRow", "ActionSheet")) ?? find(byProps("BottomSheetTitleHeader", "ActionSheetRow")) ?? find(byProps("ActionSheetRow"));
    const Row = holder?.ActionSheetRow;
    rowParts = Row ? { Row, Group: Row.Group ?? holder?.ActionSheetRowGroup, Icon: Row.Icon ?? holder?.ActionSheetIcon } : {};
    return rowParts;
}

/**
 * 行を作る部品。Discord のモジュールから見つからなければ、シートにある行のまとまりから借りる
 * （最初の行の部品、そのアイコンの部品、まとまりの部品）。
 */
export function partsFor(group: any, global: RowParts = getRowParts()): RowParts {
    const children = Array.isArray(group?.props?.children) ? group.props.children : [group?.props?.children];
    const first = children.find(isRow);
    const icon = first?.props?.icon;
    const iconType = isElement(icon) && icon.props && "source" in icon.props ? icon.type : undefined;
    return {
        Row: global.Row ?? first?.type,
        Icon: global.Icon ?? iconType,
        Group: global.Group ?? (typeof group?.type === "function" || (group?.type && typeof group.type === "object") ? group.type : undefined)
    };
}

let assetIds: Map<string, number> | null = null;

function assetAt(registry: any, id: number): any {
    try { return registry.getAssetByID(id); } catch { return undefined; }
}

/** Discord のアセット（画像）の番号を名前で探す。見つからなければ undefined */
export function findAssetId(name: string): number | undefined {
    if (!assetIds) {
        const registry = find(byProps("getAssetByID", "registerAsset")) ?? find(byProps("getAssetByID"));
        if (typeof registry?.getAssetByID !== "function") return undefined;
        const ids = new Map<string, number>();
        // 番号は 1 から順に振られる。続けて見つからなくなったら終わり
        let misses = 0;
        for (let id = 1; id < 200000 && misses < 64; id++) {
            const asset = assetAt(registry, id);
            if (!asset) { misses++; continue; }
            misses = 0;
            if (typeof asset.name === "string" && !ids.has(asset.name)) ids.set(asset.name, id);
        }
        assetIds = ids;
    }
    return assetIds.get(name);
}

function iconOf(icon: string | string[] | undefined, Icon: any) {
    if (!icon || !Icon) return undefined;
    for (const name of Array.isArray(icon) ? icon : [icon]) {
        const id = findAssetId(name);
        if (id !== undefined) return getReact().createElement(Icon, { source: id });
    }
    return undefined;
}

function hideSheet() {
    const sheets = sheetModule ?? find(byProps("openLazy", "hideActionSheet")) ?? find(byProps("hideActionSheet"));
    try {
        sheets?.hideActionSheet?.(currentKey);
    } catch {
        try { sheets?.hideActionSheet?.(); } catch { }
    }
}

function runLater(fn: () => void) {
    if (pressDelay <= 0 || typeof setTimeout !== "function") return fn();
    setTimeout(fn, pressDelay);
}

/** 押せる行（Discord の ActionSheetRow）を作る。部品が見つからなければ空 */
function buildRows(message: any, channel: any, parts: RowParts): unknown[] {
    const { Row, Icon } = parts;
    if (!Row) {
        actionSheetState.lastError = "ActionSheetRow が見つかりません";
        return [];
    }
    const rows: unknown[] = [];
    for (const action of actions.values()) {
        const row = actionRow(Row, Icon, action, message, channel);
        if (row !== undefined) rows.push(row);
    }
    return rows;
}

/**
 * 長押しメニューの 1 行。出さない行は undefined。
 * 押したときの関数はループの中で作らない（Hermes では、どの行もループの最後の行の処理になるため。api/patcher.ts を参照）
 */
function actionRow(Row: any, Icon: any, action: MessageActionDef, message: any, channel: any): unknown {
    try {
        if (action.filter && !action.filter(message, channel)) return undefined;
        const label = typeof action.label === "function" ? action.label(message, channel) : action.label;
        return getReact().createElement(Row, {
            key: `nexcord-${action.id}`,
            label,
            icon: iconOf(typeof action.icon === "function" ? action.icon(message, channel) : action.icon, Icon),
            onPress: () => {
                hideSheet();
                // Discord のメニューが閉じてから、Nexcord の画面を開く
                runLater(() => {
                    try {
                        action.onPress(message, channel);
                    } catch (err) {
                        log("error", `長押しメニューの「${label}」でエラーが出ました`, err);
                    }
                });
            }
        });
    } catch (err) {
        log("error", `長押しメニューの行（${action.id}）を作れませんでした`, err);
        return undefined;
    }
}

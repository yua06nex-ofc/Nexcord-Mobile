/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// チャットのメッセージの「行」を変える仕組み。
//
// iOS 版 Discord のチャットはネイティブ（DCDChat）が描き、JS は各メッセージの行のデータ
// （名前・名前の色・本文のノード・時刻・添付など）を作って渡すだけ。Windows 版のように部品（React）を
// 差し込むことはできないので、行のデータを作る関数の戻り値を、登録された変換（addRowTransform）で書き換える。
//
// 探す場所（上から順に試す。見つからなければ何もしない）：
//   1. 名前が RowManager のクラスの prototype.generate
//   2. ファイル modules/messages/native/renderer/RowGenerator.tsx の中の、generate を持つクラス
//   3. 名前に RowManager か RowGenerator を含み、generate を持つクラス（1・2 が見つからないときだけ）
//   4. ネイティブへ渡す直前の updateRows（行の JSON か { rows }）。1〜3 のどれかで書き換えられているときは素通しする
//
// 守ること：
// - ネイティブ側は、知らない項目や型の違う値を嫌う（その行が描かれないことがある）。
//   値は setRowField で、すでにある項目を同じ型の値でだけ置き換える。
// - Discord は解析済みの本文のノードを使い回す。ノードはその場で書き換えず、写しを作る（mapContentNodes）。
// - Discord は同じ行のデータを使い回すことがある。前回変えた値を戻してから変換し直すので、
//   変換は「Discord の元の値から作る」形で書けば、何度呼ばれても重ならない。
// - 行を作るのはチャットの描画の途中なので、例外は外に出さない。
// - 変換をすべて外しても、書き換えた generate はそのままにする（同じ行がまた来たときに、前回の変更を戻すため）。

import { log } from "../logger";
import { byStoreName, find, nameOf, waitFor, waitForFilePath } from "../metro";
import { getNativeModule } from "../native/modules";
import { after, before } from "./patcher";

/** 行の中のメッセージのデータ（形は Discord の版で変わるので、使う前に型を確かめる） */
export type RowMessage = Record<string, any>;

/** generate が返す行のデータ。メッセージの行は type が 1 */
export interface NativeRow {
    type?: unknown;
    message: RowMessage;
    [key: string]: unknown;
}

/**
 * 行を変える関数。row.message の値を setRowField で置き換える。
 * record は Discord のメッセージ（MessageRecord）。見つからないときは undefined。
 */
export type RowTransform = (row: NativeRow, record: any | undefined) => void;

export interface RowTransformOptions {
    /** 小さいほど先に動く（初期値 0）。名前を作り直すものは先に、名前の後ろに足すものは後にする */
    order?: number;
    /** 診断に出す名前 */
    name?: string;
}

interface Entry {
    fn: RowTransform;
    order: number;
    name: string;
    errors: number;
}

const ROW_GENERATOR_PATH = "modules/messages/native/renderer/RowGenerator.tsx";
const MESSAGE_ROW_TYPE = 1;
/** 本文のノードをたどる深さと数の上限（壊れたデータで止まらないように） */
const MAX_NODE_DEPTH = 12;
const MAX_NODES = 4000;

/** 診断に出す状態 */
export const messageRowsState = {
    status: "止まっている",
    /** いま行を書き換えている道 */
    via: "" as "" | "generate" | "updateRows",
    /** 書き換えたクラスやモジュール */
    targets: [] as string[],
    /** 試した候補とその結果 */
    candidates: {} as Record<string, string>,
    /** 登録されている変換の名前 */
    transforms: [] as string[],
    /** 変換に通した行の数 */
    rows: 0,
    /** 値を置き換えた回数 */
    changed: 0,
    /** 型が合わない・項目がないので置き換えなかった回数 */
    rejected: 0,
    errors: 0,
    lastError: ""
};

let entries: Entry[] = [];
let installed = false;
const cancels: (() => void)[] = [];
const unpatches: (() => void)[] = [];
const patchedTargets = new Set<object>();
let generatePatched = false;
const bridged = new Set<object>();

// ---------------------------------------------------------------- 値の置き換えと、前回の変更の取り消し

interface Change {
    target: Record<string, any>;
    key: string;
    had: boolean;
    previous: unknown;
    value: unknown;
}

/** 行のメッセージごとの、前回の変更 */
const changesOf = new WeakMap<object, Change[]>();
/** いま変換している行の変更の記録 */
let currentLog: Change[] | null = null;

export interface SetRowFieldOptions {
    /**
     * 項目がない（または null）ときも足してよい。
     * ネイティブ側が知っている項目（公開されている Mod で使われているもの）にだけ使う。
     */
    allowMissing?: boolean;
}

function sameKind(a: unknown, b: unknown) {
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    return typeof a === typeof b;
}

/**
 * 行のデータの項目を置き換える。置き換えたら true。
 * すでにある項目を、同じ型の値でだけ置き換える（allowMissing なら、ない項目も足す）。
 * 変換の中で呼ぶと、次に同じ行が来たときに元へ戻してから変換し直す。
 */
export function setRowField(target: unknown, key: string, value: unknown, options: SetRowFieldOptions = {}): boolean {
    if (!target || typeof target !== "object" || value === undefined) return false;
    const obj = target as Record<string, any>;
    let current: unknown;
    try {
        current = obj[key];
    } catch {
        return false;
    }
    if (current === value) return true;
    if (current == null ? !options.allowMissing : !sameKind(current, value)) {
        messageRowsState.rejected++;
        return false;
    }
    const had = Object.prototype.hasOwnProperty.call(obj, key);
    try {
        obj[key] = value;
    } catch {
        return false;
    }
    if (obj[key] !== value) return false;
    currentLog?.push({ target: obj, key, had, previous: current, value });
    messageRowsState.changed++;
    return true;
}

/** 前回この行に加えた変更を戻す（Discord がその後で値を変えていたら、その値はそのままにする） */
function undoChanges(root: object) {
    const log = changesOf.get(root);
    if (!log) return;
    changesOf.delete(root);
    for (let i = log.length - 1; i >= 0; i--) {
        const change = log[i];
        try {
            if (change.target[change.key] !== change.value) continue;
            if (change.had) change.target[change.key] = change.previous;
            else delete change.target[change.key];
        } catch { }
    }
}

// ---------------------------------------------------------------- 本文のノード

export type ContentNode = Record<string, any>;

/**
 * 本文のノードの木をたどり、fn が返したノードに置き換える。元の木は変えずに写しを作る。
 * 何も変わらなければ、渡した配列をそのまま返す。fn には、子を置き換えた後のノードが渡る。
 * 子は content（ノードの配列）と items（ノードの配列の配列。箇条書きなど）。
 */
export function mapContentNodes(nodes: unknown, fn: (node: ContentNode) => ContentNode | undefined | void): unknown {
    const budget = { left: MAX_NODES };
    return mapNodeList(nodes, fn, budget, 0);
}

function mapNodeList(list: unknown, fn: (node: ContentNode) => ContentNode | undefined | void, budget: { left: number; }, depth: number): unknown {
    if (!Array.isArray(list) || depth > MAX_NODE_DEPTH) return list;
    let copy: unknown[] | undefined;
    for (let i = 0; i < list.length; i++) {
        const next = mapNode(list[i], fn, budget, depth);
        if (next !== list[i]) {
            if (!copy) copy = list.slice();
            copy[i] = next;
        }
    }
    return copy ?? list;
}

function mapNode(node: unknown, fn: (node: ContentNode) => ContentNode | undefined | void, budget: { left: number; }, depth: number): unknown {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    if (--budget.left < 0) return node;
    const original = node as ContentNode;
    let current = original;

    const content = mapNodeList(original.content, fn, budget, depth + 1);
    let items: unknown = original.items;
    if (Array.isArray(original.items)) {
        let itemsCopy: unknown[] | undefined;
        for (let i = 0; i < original.items.length; i++) {
            const next = mapNodeList(original.items[i], fn, budget, depth + 1);
            if (next !== original.items[i]) {
                if (!itemsCopy) itemsCopy = original.items.slice();
                itemsCopy[i] = next;
            }
        }
        if (itemsCopy) items = itemsCopy;
    }
    if (content !== original.content || items !== original.items) {
        current = { ...original };
        if (content !== original.content) current.content = content;
        if (items !== original.items) current.items = items;
    }

    let replaced: ContentNode | undefined | void;
    try {
        replaced = fn(current);
    } catch (err) {
        noteError("本文のノードの変換", err);
    }
    return replaced && typeof replaced === "object" ? replaced : current;
}

// ---------------------------------------------------------------- 変換でよく使うもの

const storeCache = new Map<string, any>();
const storeMissAt = new Map<string, number>();

/**
 * Discord のストア（UserStore など）。見つけたら覚えておく。
 * 行を作るたびに呼ばれるので、見つからなかったときは数秒おきにしか探し直さない。
 */
export function getStore(name: string): any {
    const cached = storeCache.get(name);
    if (cached) return cached;
    const missed = storeMissAt.get(name);
    const now = Date.now();
    if (missed !== undefined && now - missed < 5000) return undefined;
    const found = find(byStoreName(name));
    if (found) {
        storeCache.set(name, found);
        storeMissAt.delete(name);
    } else {
        storeMissAt.set(name, now);
    }
    return found;
}

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** 行の送信者の ID */
export function rowAuthorId(message: RowMessage, record?: any): string | undefined {
    if (isId(message?.authorId)) return message.authorId;
    const fromRecord = record?.author?.id;
    return isId(fromRecord) ? fromRecord : undefined;
}

/** 行のチャンネルの ID */
export function rowChannelId(message: RowMessage, record?: any): string | undefined {
    if (isId(message?.channelId)) return message.channelId;
    const fromRecord = record?.channel_id ?? record?.channelId;
    return isId(fromRecord) ? fromRecord : undefined;
}

/** 行のサーバーの ID。DM なら undefined */
export function rowGuildId(message: RowMessage, record?: any): string | undefined {
    if (isId(message?.guildId)) return message.guildId;
    const channelId = rowChannelId(message, record);
    if (!channelId) return undefined;
    try {
        const guildId = getStore("ChannelStore")?.getChannel?.(channelId)?.guild_id;
        return isId(guildId) ? guildId : undefined;
    } catch {
        return undefined;
    }
}

// ---------------------------------------------------------------- 変換を動かす

function noteError(where: string, err: unknown) {
    messageRowsState.errors++;
    messageRowsState.lastError = `${where}: ${String((err as Error)?.message ?? err)}`.slice(0, 300);
}

/** メッセージの行か（generate の戻り値と、その引数で確かめる） */
export function isMessageRow(row: unknown, input?: unknown): row is NativeRow {
    if (!row || typeof row !== "object") return false;
    const message = (row as NativeRow).message;
    if (!message || typeof message !== "object" || Array.isArray(message)) return false;
    return (row as NativeRow).type === MESSAGE_ROW_TYPE || (input as { rowType?: unknown; } | undefined)?.rowType === MESSAGE_ROW_TYPE;
}

function lookupRecord(message: RowMessage): any {
    const channelId = rowChannelId(message);
    if (!channelId || !isId(message.id)) return undefined;
    try {
        return getStore("MessageStore")?.getMessage?.(channelId, message.id) ?? undefined;
    } catch {
        return undefined;
    }
}

/**
 * 登録された変換を 1 つの行に通す。置き換えた値の数を返す。
 * 前回この行に加えた変更は、先に戻す。
 */
export function runRowTransforms(row: NativeRow, record?: any): number {
    const root = row.message;
    undoChanges(root);
    const list = entries;
    if (!list.length) return 0;

    const rec = record && typeof record === "object" ? record : lookupRecord(root);
    const changes: Change[] = [];
    const previous = currentLog;
    currentLog = changes;
    try {
        for (const entry of list) {
            try {
                entry.fn(row, rec);
            } catch (err) {
                entry.errors++;
                noteError(entry.name, err);
                if (entry.errors <= 3) log("error", `メッセージの行の変換（${entry.name}）でエラー`, err);
            }
        }
    } finally {
        currentLog = previous;
    }
    if (changes.length) changesOf.set(root, changes);
    messageRowsState.rows++;
    return changes.length;
}

function onGenerated(args: any[], result: unknown) {
    try {
        if (!isMessageRow(result, args[0])) return;
        const input = args[0];
        const record = input?.message && typeof input.message === "object" ? input.message : undefined;
        runRowTransforms(result, record);
    } catch (err) {
        noteError("generate", err);
    }
}

/** generate を持つクラスを取り出す（exports そのもの・default・RowManager の順に見る） */
export function resolveRowManager(exports: unknown): { prototype: { generate: (...args: any[]) => any; }; } | undefined {
    const e = exports as any;
    const candidates: unknown[] = [];
    try {
        candidates.push(e, e?.default, e?.RowManager, e?.default?.RowManager);
    } catch {
        return undefined;
    }
    for (const candidate of candidates) {
        try {
            if (candidate && typeof (candidate as any).prototype?.generate === "function") return candidate as any;
        } catch { }
    }
    return undefined;
}

function updateStatus() {
    if (!entries.length) messageRowsState.status = installed ? "変換なし（仕組みは待機中）" : "止まっている";
    else if (generatePatched) messageRowsState.status = "動いている（generate）";
    else if (bridged.size) messageRowsState.status = "動いている（updateRows で代用）";
    else messageRowsState.status = "探しています（チャットを開くと見つかることがあります）";
    messageRowsState.via = generatePatched ? "generate" : bridged.size ? "updateRows" : "";
}

function patchGenerate(cls: { prototype: any; }, label: string, onlyIfNone = false) {
    if (onlyIfNone && generatePatched) {
        messageRowsState.candidates[label] = "ほかの候補で書き換え済み";
        return;
    }
    const proto = cls.prototype;
    if (patchedTargets.has(proto)) {
        messageRowsState.candidates[label] = "同じクラス（書き換え済み）";
        return;
    }
    try {
        unpatches.push(after(proto, "generate", (args, result) => {
            onGenerated(args, result);
            return undefined;
        }));
        patchedTargets.add(proto);
        generatePatched = true;
        messageRowsState.targets.push(`${nameOf(cls) ?? "(名前なし)"}.prototype.generate`);
        messageRowsState.candidates[label] = "見つけて書き換えました";
    } catch (err) {
        messageRowsState.candidates[label] = `書き換えられません: ${String((err as Error)?.message ?? err)}`;
    }
    updateStatus();
}

// ---------------------------------------------------------------- 4 つめの候補：updateRows

function asBridgeRow(value: unknown): NativeRow | undefined {
    if (!value || typeof value !== "object") return undefined;
    if (isMessageRow(value)) return value;
    const nested = (value as { row?: unknown; }).row;
    return isMessageRow(nested) ? nested : undefined;
}

function applyToRowList(container: any, apply: (row: NativeRow) => boolean, depth: number): boolean {
    if (depth > 2 || !container || typeof container !== "object") return false;
    if (!Array.isArray(container)) {
        const rows = container.rows ?? container.data;
        if (typeof rows === "string") {
            const next = transformRowsPayload(rows, apply);
            if (next === rows) return false;
            if (container.rows === rows) container.rows = next;
            else container.data = next;
            return true;
        }
        return Array.isArray(rows) ? applyToRowList(rows, apply, depth + 1) : false;
    }
    let changed = false;
    for (const item of container) {
        const row = asBridgeRow(item);
        if (row && apply(row)) changed = true;
    }
    return changed;
}

/**
 * updateRows に渡す行（JSON の文字か、{ rows } のオブジェクト）に、apply を通す。
 * 文字なら変わったときだけ JSON に戻した新しい文字を、オブジェクトならその場で変えて同じものを返す。
 */
export function transformRowsPayload(payload: unknown, apply: (row: NativeRow) => boolean): unknown {
    if (typeof payload === "string") {
        if (!/^\s*[[{]/.test(payload)) return payload;
        let parsed: unknown;
        try {
            parsed = JSON.parse(payload);
        } catch {
            return payload;
        }
        return applyToRowList(parsed, apply, 0) ? JSON.stringify(parsed) : payload;
    }
    if (payload && typeof payload === "object") applyToRowList(payload, apply, 0);
    return payload;
}

/** updateRows のために作った文字（ネイティブの手前で 2 度通ったとき、もう一度変えないため） */
const produced: string[] = [];

function remember(text: string) {
    produced.push(text);
    if (produced.length > 8) produced.shift();
}

function bridgeArgs(args: any[]): any[] | void {
    if (generatePatched || !entries.length) return;
    let next = args;
    try {
        for (let i = 0; i < args.length; i++) {
            const arg = args[i];
            if (typeof arg === "string" ? produced.includes(arg) : !arg || typeof arg !== "object") continue;
            const replaced = transformRowsPayload(arg, row => runRowTransforms(row) > 0);
            if (replaced !== arg) {
                if (next === args) next = args.slice();
                next[i] = replaced;
                if (typeof replaced === "string") remember(replaced);
            }
        }
    } catch (err) {
        noteError("updateRows", err);
        return;
    }
    return next === args ? undefined : next;
}

function patchBridge(target: unknown, label: string) {
    if (!target || (typeof target !== "object" && typeof target !== "function")) {
        messageRowsState.candidates[label] = "見つかりません";
        return;
    }
    const obj = target as Record<string, unknown>;
    if (bridged.has(obj)) {
        messageRowsState.candidates[label] = "同じもの（書き換え済み）";
        return;
    }
    let fn: unknown;
    try {
        fn = obj.updateRows;
    } catch { }
    if (typeof fn !== "function") {
        messageRowsState.candidates[label] = "updateRows がありません";
        return;
    }
    try {
        unpatches.push(before(obj, "updateRows", bridgeArgs));
        bridged.add(obj);
        messageRowsState.targets.push(`${label}.updateRows`);
        messageRowsState.candidates[label] = "見つけて書き換えました（generate が見つからないときだけ使う）";
    } catch (err) {
        messageRowsState.candidates[label] = `書き換えられません: ${String((err as Error)?.message ?? err)}`;
    }
    updateStatus();
}

// ---------------------------------------------------------------- 入れる・外す

function install() {
    if (installed) return;
    installed = true;
    const pending = "待っています";

    const byRowManagerName = "名前 RowManager";
    messageRowsState.candidates[byRowManagerName] = pending;
    cancels.push(waitFor(m => {
        const cls = resolveRowManager(m);
        return !!cls && nameOf(cls) === "RowManager";
    }, exports => {
        const cls = resolveRowManager(exports);
        if (cls) patchGenerate(cls, byRowManagerName);
    }));

    const byPath = "ファイル RowGenerator.tsx";
    messageRowsState.candidates[byPath] = pending;
    cancels.push(waitForFilePath(ROW_GENERATOR_PATH, exports => {
        const cls = resolveRowManager(exports);
        if (cls) patchGenerate(cls, byPath);
        else messageRowsState.candidates[byPath] = "generate を持つクラスがありません";
    }));

    const byRowName = "名前に RowManager・RowGenerator を含むクラス";
    messageRowsState.candidates[byRowName] = pending;
    cancels.push(waitFor(m => {
        const cls = resolveRowManager(m);
        return !!cls && /Row(?:Manager|Generator)/.test(nameOf(cls) ?? "");
    }, exports => {
        const cls = resolveRowManager(exports);
        if (cls) patchGenerate(cls, byRowName, true);
    }));

    const byBridgeProps = "updateRows を持つモジュール";
    messageRowsState.candidates[byBridgeProps] = pending;
    cancels.push(waitFor(m => typeof m.updateRows === "function" && typeof m.clearRows === "function", exports => {
        patchBridge(exports, byBridgeProps);
    }));
    for (const name of ["NativeChatModule", "DCDChatManager"]) {
        try {
            patchBridge(getNativeModule(name)?.module, name);
        } catch (err) {
            messageRowsState.candidates[name] = `調べられません: ${String((err as Error)?.message ?? err)}`;
        }
    }
    updateStatus();
}

/**
 * メッセージの行を変える関数を登録する。外す関数を返す。
 * 行を作る関数が見つかるまでは何もしない（見つかったときから動く）。
 * 外しても、すでに描かれた行は、次に Discord が行を作り直すまでそのまま。
 */
export function addRowTransform(fn: RowTransform, options: RowTransformOptions = {}): () => void {
    const entry: Entry = { fn, order: options.order ?? 0, name: options.name ?? (fn.name || "名前なし"), errors: 0 };
    entries = [...entries, entry].sort((a, b) => a.order - b.order);
    messageRowsState.transforms = entries.map(e => e.name);
    try {
        install();
    } catch (err) {
        noteError("仕組みの準備", err);
    }
    updateStatus();
    let removed = false;
    return () => {
        if (removed) return;
        removed = true;
        entries = entries.filter(e => e !== entry);
        messageRowsState.transforms = entries.map(e => e.name);
        updateStatus();
    };
}

/** テスト用：すべて外して最初の状態に戻す */
export function resetMessageRowsForTesting() {
    for (const cancel of cancels.splice(0)) {
        try { cancel(); } catch { }
    }
    for (const unpatch of unpatches.splice(0)) {
        try { unpatch(); } catch { }
    }
    entries = [];
    installed = false;
    generatePatched = false;
    produced.length = 0;
    patchedTargets.clear();
    bridged.clear();
    storeCache.clear();
    storeMissAt.clear();
    currentLog = null;
    Object.assign(messageRowsState, {
        status: "止まっている", via: "", targets: [], candidates: {}, transforms: [],
        rows: 0, changed: 0, rejected: 0, errors: 0, lastError: ""
    });
}

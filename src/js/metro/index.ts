/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の JS は Metro でまとめられている。各モジュールの中身（exports）を探す。
// Windows 版の findByProps / findByCode に相当するもの。
// 正規表現でソースを書き換える方式は Hermes のバイトコードでは使えないので、
// 初期化済みのモジュールの exports を調べて、関数を差し替える（api/patcher.ts）方式をとる。
// モジュールの一覧は hook.ts が __d を横取りして作る。

import { onModuleInitialized, requireModule, tracked } from "./hook";

export { hookState, initDepthStats, installMetroHook, onDeepInit, onModuleInitialized, pathStats, requireModule, tracked } from "./hook";

export interface ModuleRecord {
    publicModule?: { exports?: unknown; };
    isInitialized?: boolean;
    hasError?: boolean;
    verboseName?: string;
}

export interface Registry {
    /** どこから見つけたか（診断用） */
    kind: string;
    size: number;
    entries(): Iterable<[unknown, ModuleRecord]>;
}

type RecordStore = Map<unknown, ModuleRecord> | Record<string, ModuleRecord>;

/** 別の realm で作られた Map でも見分ける */
export function isMap(value: unknown): value is Map<unknown, any> {
    return Object.prototype.toString.call(value) === "[object Map]";
}

function wrap(kind: string, store: RecordStore): Registry {
    if (isMap(store)) return { kind, get size() { return store.size; }, entries: () => store.entries() };
    return { kind, get size() { return Object.keys(store).length; }, entries: () => Object.entries(store) };
}

function isStore(value: unknown): value is RecordStore {
    if (isMap(value)) return true;
    if (!value || typeof value !== "object") return false;
    // { [id]: { publicModule, isInitialized, ... } } の形か、最初のいくつかで確かめる
    const keys = Object.keys(value).slice(0, 5);
    return keys.length > 0 && keys.every(k => {
        const rec = (value as Record<string, unknown>)[k];
        return !!rec && typeof rec === "object" && ("publicModule" in rec || "isInitialized" in rec || "factory" in rec);
    });
}

let registry: Registry | null | undefined;

/** Metro のモジュール一覧を返す。見つからなければ null */
export function getRegistry(): Registry | null {
    if (registry) return registry;
    if (tracked.size > 0) return registry = wrap("nexcord（__d の横取り）", tracked);
    const g = globalThis as { modules?: unknown; __r?: { getModules?: () => unknown; }; };
    registry = null;
    try {
        if (isStore(g.modules)) registry = wrap("globalThis.modules", g.modules);
        else {
            const fromRequire = typeof g.__r?.getModules === "function" ? g.__r.getModules() : undefined;
            if (isStore(fromRequire)) registry = wrap("__r.getModules()", fromRequire);
        }
    } catch {
        registry = null;
    }
    return registry;
}

/** テストや診断のために、一覧を差し替える */
export function setRegistryForTesting(store: RecordStore | null) {
    registry = store ? wrap("test", store) : undefined;
}

export type Filter = (exports: any) => boolean;

const PROBE = "__nexcord_probe_" + Math.random().toString(36).slice(2);

/**
 * どんな名前を聞いても何かを返す Proxy（Discord の遅延読み込みや翻訳の入れ物）を見分ける。
 * こういうものは byProps にいつでも当たってしまうので、検索から外す。
 */
export function isProxyLike(value: any) {
    try {
        return value[PROBE] !== undefined;
    } catch {
        return true;
    }
}

function safeTest(filter: Filter, value: unknown) {
    if (value == null || (typeof value !== "object" && typeof value !== "function")) return false;
    if (isProxyLike(value)) return false;
    try {
        return filter(value);
    } catch {
        return false;
    }
}

export interface FindOptions {
    /** exports そのものではなく exports.default を返す */
    preferDefault?: boolean;
}

/** 初期化済みのモジュールから、条件に合う最初の exports（または exports.default）を返す */
export function find(filter: Filter, options: FindOptions = {}): any {
    return findAll(filter, options, 1)[0];
}

export function findAll(filter: Filter, options: FindOptions = {}, limit = Infinity): any[] {
    const reg = getRegistry();
    if (!reg) return [];
    const results: any[] = [];
    for (const [, rec] of reg.entries()) {
        if (!rec?.isInitialized || rec.hasError) continue;
        const exports = rec.publicModule?.exports as any;
        if (exports == null) continue;

        // let で後から入れる形にしない（ループの中の let は、Hermes では前の回の値が残ることがあるため）
        const hit = safeTest(filter, exports) ? (options.preferDefault && exports.default != null ? exports.default : exports)
            : exports.default != null && safeTest(filter, exports.default) ? exports.default
            : undefined;
        if (hit === undefined) continue;

        results.push(hit);
        if (results.length >= limit) break;
    }
    return results;
}

export const byProps = (...props: string[]): Filter => m => props.every(p => m[p] !== undefined);

/** 関数コンポーネントや memo・forwardRef で包まれたものの名前 */
export function nameOf(value: any): string | undefined {
    if (!value) return undefined;
    if (typeof value === "function") return value.displayName ?? value.name;
    if (typeof value === "object") return value.displayName ?? nameOf(value.type) ?? nameOf(value.render);
    return undefined;
}

export const byName = (name: string): Filter => m => nameOf(m) === name;

export const byStoreName = (name: string): Filter => m => typeof m.getName === "function" && m.getName() === name;

export function findByProps(...props: string[]) {
    return find(byProps(...props));
}

export function findByName(name: string) {
    return find(byName(name));
}

export function findByStoreName(name: string) {
    return find(byStoreName(name));
}

/** 初期化済みのモジュールの数（診断用） */
export function countInitialized() {
    const reg = getRegistry();
    if (!reg) return 0;
    let count = 0;
    for (const [, rec] of reg.entries()) if (rec?.isInitialized) count++;
    return count;
}

/** Discord のファイルのパスでモジュールを探す（必要なら初期化する）。パスが分かる場合だけ使える */
export function findByFilePath(path: string, initialize = true): any {
    for (const mod of tracked.values()) {
        if (mod.filePath !== path) continue;
        if (mod.isInitialized) return mod.publicModule?.exports;
        return initialize ? requireModule(mod.id) : undefined;
    }
    return undefined;
}

function matchExports(filter: Filter, exports: any) {
    if (exports == null) return undefined;
    if (safeTest(filter, exports)) return exports;
    if (exports.default != null && safeTest(filter, exports.default)) return exports.default;
    return undefined;
}

/**
 * 条件に合うモジュールが初期化されたら callback を呼ぶ（すでにあればすぐ呼ぶ）。1 回だけ。
 * Discord の画面のモジュールは、その画面を初めて開いたときに初期化されることが多い。
 */
export function waitFor(filter: Filter, callback: (exports: any) => void) {
    const existing = find(filter);
    if (existing !== undefined) {
        callback(existing);
        return () => { };
    }
    let done = false;
    const off = onModuleInitialized(mod => {
        if (done) return;
        const hit = matchExports(filter, mod.publicModule?.exports);
        if (hit === undefined) return;
        done = true;
        off();
        callback(hit);
    });
    return () => { done = true; off(); };
}

/** Discord のファイルのパスのモジュールが初期化されたら callback を呼ぶ（すでにあればすぐ呼ぶ）。1 回だけ */
export function waitForFilePath(path: string, callback: (exports: any) => void) {
    for (const mod of tracked.values()) {
        if (mod.filePath === path && mod.isInitialized) {
            callback(mod.publicModule?.exports);
            return () => { };
        }
    }
    let done = false;
    const off = onModuleInitialized(mod => {
        if (done || mod.filePath !== path) return;
        done = true;
        off();
        callback(mod.publicModule?.exports);
    });
    return () => { done = true; off(); };
}

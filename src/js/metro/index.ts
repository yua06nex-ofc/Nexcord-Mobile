/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の JS は Metro でまとめられている。各モジュールの中身（exports）を探す。
// Windows 版の findByProps / findByCode に相当するもの。
// 正規表現でソースを書き換える方式は Hermes のバイトコードでは使えないので、
// すでに初期化済みのモジュールの exports を調べて、関数を差し替える（api/patcher.ts）方式をとる。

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
    if (isMap(store)) return { kind, size: store.size, entries: () => store.entries() };
    return { kind, size: Object.keys(store).length, entries: () => Object.entries(store) };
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
    if (registry !== undefined) return registry;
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
    registry = store ? wrap("test", store) : null;
}

export type Filter = (exports: any) => boolean;

function safeTest(filter: Filter, value: unknown) {
    if (value == null || (typeof value !== "object" && typeof value !== "function")) return false;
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

        let hit: unknown;
        if (safeTest(filter, exports)) hit = options.preferDefault && exports.default != null ? exports.default : exports;
        else if (exports.default != null && safeTest(filter, exports.default)) hit = exports.default;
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

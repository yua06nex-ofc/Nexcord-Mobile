/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の JS より先に動いて、Metro のモジュール定義（__d）を横取りする。
// Metro はモジュールの一覧を外から見えない場所にしまうので、定義されるたびに自前の一覧へ写す。
// 各モジュールの初期化（factory の実行）も包んで、初期化が終わったら知らせる。
//
// ファイルのパス：Discord の iOS 版は __d にパスを渡さない（引数は 3 つ）。代わりに、各モジュールの
// 最後で importTracker の fileFinishedImporting("modules/…/X.tsx") を呼ぶ。そこを横取りして、
// そのとき初期化中のモジュールにパスを付ける。

import { crumb } from "../lib/crumbs";
import { setProperty } from "../lib/props";

export interface TrackedModule {
    id: unknown;
    /** Discord がモジュール定義に付けているファイルのパス（あれば） */
    filePath?: string;
    publicModule?: { exports?: unknown; };
    isInitialized: boolean;
    hasError: boolean;
    /** 直前に動いた処理の記録に使う名前（読み込みが終わってパスが分かったら付け直す） */
    crumbName?: string;
}

export const tracked = new Map<unknown, TrackedModule>();

/** 診断用：__d がどんな引数で呼ばれたか */
export const defineStats = {
    calls: 0,
    argCounts: {} as Record<number, number>,
    extraArgTypes: {} as Record<string, number>,
    extraArgSamples: [] as string[]
};

type Listener = (mod: TrackedModule) => void;
const listeners = new Set<Listener>();

/** モジュールの初期化が終わるたびに呼ぶ。外すための関数を返す */
export function onModuleInitialized(listener: Listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** 診断用：ファイルのパスの取り方 */
export const pathStats = {
    tracker: "未発見" as "未発見" | "横取り済み" | "横取りできず",
    named: 0
};

/** 初期化中のモジュール（入れ子になるので積む） */
const initializing: TrackedModule[] = [];

/**
 * 診断用：モジュールの初期化の入れ子の深さ。v0.0.38 の実機で、送信を押すと「呼び出しが深すぎる」エラーで
 * 止まったため、初期化の入れ子がどこまで深くなるかと、そのときの並び（内側のファイル）を残す。
 */
export const initDepthStats = { max: 0, chain: "", stack: "" };

function noteDepth() {
    const depth = initializing.length;
    if (depth <= initDepthStats.max) return;
    initDepthStats.max = depth;
    if (depth >= 24) {
        initDepthStats.chain = initializing.slice(-6).map(m => {
            const path = m.filePath ?? String(m.id);
            return path.slice(path.lastIndexOf("/") + 1);
        }).join(" › ");
    }
    if (depth >= 80 && !initDepthStats.stack) {
        try {
            initDepthStats.stack = String(new Error("深い初期化").stack ?? "").slice(0, 60000);
            for (const listener of deepInitListeners) {
                try { listener(`モジュールの初期化の入れ子が 80 段を超えた（内側 ${initDepthStats.chain}）`, initDepthStats.stack); } catch { }
            }
        } catch { }
    }
}

/** モジュールの初期化の入れ子が 80 段を超えたときに知らせる先（1 回だけ。送信の記録が設定に書くのに使う） */
const deepInitListeners = new Set<(title: string, stack: string) => void>();
export function onDeepInit(listener: (title: string, stack: string) => void) {
    deepInitListeners.add(listener);
    return () => { deepInitListeners.delete(listener); };
}

function hookImportTracker(exports: any) {
    if (pathStats.tracker !== "未発見") return;
    const original = exports.fileFinishedImporting;
    const wrapper = function (this: unknown, ...args: unknown[]) {
        const path = args[0];
        const current = initializing[initializing.length - 1];
        if (typeof path === "string" && current && !current.filePath) {
            current.filePath = path;
            pathStats.named++;
        }
        return original.apply(this, args);
    };
    pathStats.tracker = setProperty(exports, "fileFinishedImporting", wrapper) ? "横取り済み" : "横取りできず";
}

let state: "none" | "installed" | "late" = "none";
let realDefine: ((...args: any[]) => unknown) | undefined;

export function hookState() {
    return state;
}

function noteArgs(args: unknown[]) {
    defineStats.calls++;
    defineStats.argCounts[args.length] = (defineStats.argCounts[args.length] ?? 0) + 1;
    for (let i = 3; i < args.length; i++) {
        const type = `${i}:${typeof args[i]}`;
        defineStats.extraArgTypes[type] = (defineStats.extraArgTypes[type] ?? 0) + 1;
        if (defineStats.extraArgSamples.length < 3 && typeof args[i] !== "undefined") {
            defineStats.extraArgSamples.push(`${i}=${String(args[i]).slice(0, 80)}`);
        }
    }
}

function notify(mod: TrackedModule) {
    for (const listener of listeners) {
        try {
            listener(mod);
        } catch { }
    }
}

function wrappedDefine(this: unknown, factory: unknown, moduleId: unknown, ...rest: unknown[]) {
    noteArgs([factory, moduleId, ...rest]);

    let mod = tracked.get(moduleId);
    if (!mod) {
        mod = { id: moduleId, isInitialized: false, hasError: false };
        // Metro の define は (factory, id, dependencyMap, verboseName?) の形。4 つめが文字列ならファイルのパス
        if (typeof rest[1] === "string") mod.filePath = rest[1];
        tracked.set(moduleId, mod);
    }
    const record = mod;

    const wrappedFactory = typeof factory !== "function" ? factory : function (this: unknown, ...args: unknown[]) {
        // Metro は factory(global, require, importDefault, importAll, module, exports, dependencyMap) の順で呼ぶ
        const moduleObject = args[4];
        if (moduleObject && typeof moduleObject === "object") record.publicModule = moduleObject as TrackedModule["publicModule"];
        initializing.push(record);
        noteDepth();
        crumb(record.crumbName ?? (record.crumbName = `読込 ${String(record.id)}`), initializing.length);
        let result: unknown;
        try {
            result = (factory as (...a: unknown[]) => unknown).apply(this, args);
        } catch (err) {
            record.hasError = true;
            throw err;
        } finally {
            initializing.pop();
        }
        record.isInitialized = true;
        if (record.filePath) record.crumbName = `読込 ${record.filePath.slice(record.filePath.lastIndexOf("/") + 1)}`;
        crumb(`読込おわり ${record.crumbName?.slice(3) ?? String(record.id)}`, initializing.length + 1);
        if (pathStats.tracker === "未発見") {
            const exports = (record.publicModule as any)?.exports;
            const holder = typeof exports?.fileFinishedImporting === "function" ? exports
                : typeof exports?.default?.fileFinishedImporting === "function" ? exports.default
                : undefined;
            if (holder) {
                try { hookImportTracker(holder); } catch { pathStats.tracker = "横取りできず"; }
            }
        }
        notify(record);
        return result;
    };

    return realDefine!.call(this, wrappedFactory, moduleId, ...rest);
}

/**
 * __d を横取りする。Discord の JS より先に呼ぶこと。
 * すでに __d がある（Discord の後に読み込まれた）ときは何もせず false を返す。
 */
export function installMetroHook(): boolean {
    if (state === "installed") return true;
    const g = globalThis as Record<string, unknown>;
    if (Object.getOwnPropertyDescriptor(g, "__d")) {
        state = "late";
        return false;
    }

    // Metro の require の下準備が global.__d = define で入れるので、そこを受け取る
    Object.defineProperty(g, "__d", {
        configurable: true,
        enumerable: false,
        get() {
            return realDefine ? wrappedDefine : undefined;
        },
        set(value) {
            realDefine = typeof value === "function" ? value as typeof realDefine : undefined;
        }
    });
    state = "installed";
    return true;
}

/** Metro の require でモジュールを読み込む（まだなら初期化する） */
export function requireModule(id: unknown): any {
    const r = (globalThis as { __r?: (id: unknown) => unknown; }).__r;
    if (typeof r !== "function") return undefined;
    return r(id);
}

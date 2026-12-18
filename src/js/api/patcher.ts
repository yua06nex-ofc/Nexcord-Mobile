/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// オブジェクトの関数を差し替える。同じ関数に複数のパッチを重ねられ、どの順でも外せる。
//
// v0.0.38 の実機で、送信を押すと「Maximum call stack size exceeded (native stack depth)」で止まった。
// 呼び出しが深くなりすぎた場所を突き止めるため、包んだ関数の入れ子の深さを数え、深くなったときの
// 並び（どの関数が何段重なったか）を 1 回だけ残す（数えるだけなので軽い）。
// また、instead のパッチでエラーが出たとき、以前は元の処理をもう一度呼び直していた。元の処理の中で
// 出たエラーまで呼び直すと、同じ処理が 2 回走る（送信なら 2 通）うえ、入れ子の各段で呼び直しが重なって
// とても長く固まる。呼び直すのは、パッチ自身が元の処理を呼ぶ前に失敗したときだけにする。

import { setProperty } from "../lib/props";
import { log } from "../logger";

type AnyFn = (...args: any[]) => any;
export type BeforeHook = (args: any[]) => any[] | void;
export type AfterHook = (args: any[], result: any) => any;
export type InsteadHook = (args: any[], original: AnyFn) => any;

interface PatchState {
    original: AnyFn;
    before: Set<BeforeHook>;
    after: Set<AfterHook>;
    instead: InsteadHook[];
}

const STATE = Symbol.for("nexcord.patcher");

/** 包んだ関数の入れ子の深さ（診断用）。深くなったときの並びを 1 回だけ残す */
export const patchDepthState = {
    /** いちばん深かった段数 */
    max: 0,
    /** DEEP 段を超えたときの、外から内への関数の並び（続いたものはまとめる） */
    deep: "",
    /** 包んだ関数の数 */
    patched: 0,
    /** DEEP 段を超えたときの呼び出し順（生のスタック。診断で縮めて出す） */
    stack: ""
};
const DEEP = 48;
const chain: string[] = [];

/** 続いた同じ名前をまとめて「名前 ×n」にする */
export function squeeze(names: string[], limit = 14): string {
    const out: string[] = [];
    let i = 0;
    while (i < names.length) {
        let n = 1;
        while (i + n < names.length && names[i + n] === names[i]) n++;
        out.push(n > 1 ? `${names[i]} ×${n}` : names[i]);
        i += n;
    }
    if (out.length <= limit) return out.join(" › ");
    const head = out.slice(0, Math.ceil(limit / 2));
    const tail = out.slice(-Math.floor(limit / 2));
    return `${head.join(" › ")} › …${out.length - limit} 個… › ${tail.join(" › ")}`;
}

/** 包んだ関数の一覧（診断用：パッチが積み重なっていないかを見る） */
const registry: { method: string; state: PatchState; }[] = [];

/** 診断用：パッチが多く重なっている関数（instead・before・after の数） */
export function crowdedPatches(min = 3): string[] {
    return registry
        .map(({ method, state }) => ({ method, n: state.instead.length + state.before.size + state.after.size, state }))
        .filter(r => r.n >= min)
        .sort((a, b) => b.n - a.n)
        .slice(0, 8)
        .map(r => `${r.method}（instead ${r.state.instead.length}・before ${r.state.before.size}・after ${r.state.after.size}）`);
}

/** 特定の関数に重なっているパッチの数（診断用） */
export function patchCount(target: any, method: string) {
    const state: PatchState | undefined = target?.[method]?.[STATE];
    return state ? { instead: state.instead.length, before: state.before.size, after: state.after.size } : undefined;
}

function getState(target: any, method: string): PatchState {
    const current = target[method];
    if (typeof current !== "function") throw new TypeError(`${method} は関数ではありません`);
    const existing: PatchState | undefined = current[STATE];
    if (existing) return existing;

    const state: PatchState = { original: current, before: new Set(), after: new Set(), instead: [] };
    const patched = function (this: unknown, ...args: any[]) {
        chain.push(method);
        if (chain.length > patchDepthState.max) {
            patchDepthState.max = chain.length;
            if (chain.length >= DEEP && !patchDepthState.deep) {
                patchDepthState.deep = squeeze(chain);
                try { patchDepthState.stack = String(new Error("深い呼び出し").stack ?? "").slice(0, 60000); } catch { }
            }
        }
        try {
            for (const hook of state.before) {
                try {
                    const replaced = hook(args);
                    if (Array.isArray(replaced)) args = replaced;
                } catch (err) {
                    log("error", `before パッチ（${method}）でエラー`, err);
                }
            }

            let result: any;
            if (!state.instead.length) {
                result = state.original.apply(this, args);
            } else {
                const self = this;
                let call: AnyFn = (...a: any[]) => state.original.apply(self, a);
                for (const hook of state.instead) {
                    const next = call;
                    call = (...a: any[]) => {
                        let entered = false;
                        const inner = (...b: any[]) => {
                            entered = true;
                            return next(...b);
                        };
                        try {
                            return hook(a, inner);
                        } catch (err) {
                            // 元の処理（内側）の中で出たエラーと、呼び出しが深すぎるエラーは、そのまま外へ（呼び直さない）
                            if (entered || err instanceof RangeError) throw err;
                            log("error", `instead パッチ（${method}）でエラー`, err);
                            return next(...a);
                        }
                    };
                }
                result = call(...args);
            }

            for (const hook of state.after) {
                try {
                    const replaced = hook(args, result);
                    if (replaced !== undefined) result = replaced;
                } catch (err) {
                    log("error", `after パッチ（${method}）でエラー`, err);
                }
            }
            return result;
        } finally {
            chain.pop();
        }
    } as AnyFn & { [STATE]?: PatchState; };

    Object.defineProperty(patched, STATE, { value: state });
    Object.defineProperty(patched, "name", { value: state.original.name, configurable: true });
    for (const key of Object.keys(state.original)) {
        try { (patched as any)[key] = (state.original as any)[key]; } catch { }
    }
    if (!setProperty(target, method, patched)) throw new TypeError(`${method} を書き換えられません`);
    registry.push({ method, state });
    patchDepthState.patched++;
    return state;
}

function cleanup(target: any, method: string, state: PatchState) {
    if (state.before.size || state.after.size || state.instead.length) return;
    if (target[method]?.[STATE] === state) setProperty(target, method, state.original);
    const i = registry.findIndex(r => r.state === state);
    if (i !== -1) registry.splice(i, 1);
}

/** 元の関数の前に動かす。配列を返すと引数を置き換える */
export function before(target: any, method: string, hook: BeforeHook) {
    const state = getState(target, method);
    state.before.add(hook);
    return () => { state.before.delete(hook); cleanup(target, method, state); };
}

/** 元の関数の後に動かす。undefined 以外を返すと戻り値を置き換える */
export function after(target: any, method: string, hook: AfterHook) {
    const state = getState(target, method);
    state.after.add(hook);
    return () => { state.after.delete(hook); cleanup(target, method, state); };
}

/** 元の関数の代わりに動かす。original を呼べば元の処理（または内側のパッチ）を実行する */
export function instead(target: any, method: string, hook: InsteadHook) {
    const state = getState(target, method);
    state.instead.push(hook);
    return () => {
        const i = state.instead.indexOf(hook);
        if (i !== -1) state.instead.splice(i, 1);
        cleanup(target, method, state);
    };
}

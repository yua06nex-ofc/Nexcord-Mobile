/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// オブジェクトの関数を差し替える。同じ関数に複数のパッチを重ねられ、どの順でも外せる。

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

function getState(target: any, method: string): PatchState {
    const current = target[method];
    if (typeof current !== "function") throw new TypeError(`${method} は関数ではありません`);
    const existing: PatchState | undefined = current[STATE];
    if (existing) return existing;

    const state: PatchState = { original: current, before: new Set(), after: new Set(), instead: [] };
    const patched = function (this: unknown, ...args: any[]) {
        for (const hook of state.before) {
            try {
                const replaced = hook(args);
                if (Array.isArray(replaced)) args = replaced;
            } catch (err) {
                log("error", `before パッチ（${method}）でエラー`, err);
            }
        }

        const callOriginal = (...a: any[]) => state.original.apply(this, a);
        let call: AnyFn = callOriginal;
        for (const hook of state.instead) {
            const next = call;
            call = (...a: any[]) => {
                try {
                    return hook(a, next);
                } catch (err) {
                    log("error", `instead パッチ（${method}）でエラー`, err);
                    return next(...a);
                }
            };
        }
        let result = call(...args);

        for (const hook of state.after) {
            try {
                const replaced = hook(args, result);
                if (replaced !== undefined) result = replaced;
            } catch (err) {
                log("error", `after パッチ（${method}）でエラー`, err);
            }
        }
        return result;
    } as AnyFn & { [STATE]?: PatchState; };

    Object.defineProperty(patched, STATE, { value: state });
    Object.defineProperty(patched, "name", { value: state.original.name, configurable: true });
    for (const key of Object.keys(state.original)) {
        try { (patched as any)[key] = (state.original as any)[key]; } catch { }
    }
    if (!setProperty(target, method, patched)) throw new TypeError(`${method} を書き換えられません`);
    return state;
}

function cleanup(target: any, method: string, state: PatchState) {
    if (state.before.size || state.after.size || state.instead.length) return;
    if (target[method]?.[STATE] === state) setProperty(target, method, state.original);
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

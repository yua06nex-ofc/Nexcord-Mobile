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
// instead のパッチでエラーが出たときは、ログに残して元の処理（内側）で続ける。
// v0.0.39 で「元の処理の中で出たエラー」と「呼び出しが深すぎるエラー」を外へ出すようにしたところ、
// エラーが Discord の外まで届いて、送信を押すとアプリが落ちた。そのため v0.0.38 までと同じ受け止め方に戻した。
// ログは関数とエラーの種類ごとに 1 回だけにする（深い呼び出しで何度も受け止めると、ログを作るだけで固まるため）。
// 受け止めた回数は診断に出す。
//
// v0.0.40 の実機では、送信を押すとエラーも出ずに固まったままになった。
// 呼び出しが深すぎるエラー（RangeError）を、入れ子になった instead の包みがそれぞれ受け止めてやり直すと、
// やり直しのたびにまた深くなってあふれ、やり直しの数が段数に応じて倍々に増える（終わらない）。
// v0.0.38 では、受け止めるたびにログを作ろうとしてそれもあふれ、やり直さずに外へ出ていたので、1.8 秒で終わっていた。
// そこで RangeError だけは、どの包みでもやり直さずにそのまま外へ渡す（包みがないときと同じ動き）。
// その最中はスタックが残り少ないので、エラーを覚えて直前の処理の記録を止めるだけにし、
// いちばん外の包みまで戻ってから（浅いところで）ログと記録を残す。
// また、包んだ関数の入れ子が 48 段を超えたら、あふれる前に知らせる（記録を設定に残せるように）。
//
// 輪を断つ仕組み：Hermes では、JS どうしの呼び出しはネイティブのスタックを使わない。それでも
// 「(native stack depth)」であふれたのは、輪の中に包み（apply を通る）があるからだと考えている。
// 同じ関数が、包みの中で自分を 20 回入れ子に呼んだら、それより深い呼び出しでは Nexcord の処理を飛ばして
// 元の処理だけを呼ぶ（Nexcord の処理が輪を作っていたなら、ここで輪が切れる）。どの関数だったかは知らせる。
//
// v0.0.41 の実機で、本当の原因が分かった。Discord の iOS 版の Hermes は、外から読み込んだ JS の let・const を
// ループの 1 回ごとに分けない（関数全体で 1 つの変数になる）。instead のつなぎをループの中のアロー関数で
// 作っていたので、2 つ以上重なると、つなぎ先がみな最後のパッチになり、パッチが自分を呼び続けていた
// （送信の関数に 3 つ重なっていた）。つなぎは linkInstead（ループの外の関数）で作る。
// 同じ形がほかに入らないよう、scripts/loopClosures の検査をテストと組み立てで流している。

import { crumb, freezeCrumbs, holdCrumbs } from "../lib/crumbs";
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
    /** いま、この関数の包みの中にいる数（自分を入れ子に呼ぶと増える） */
    active: number;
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
    stack: "",
    /** instead のパッチでエラーを受け止めた関数と回数（「関数：エラーの種類」ごと） */
    caught: {} as Record<string, number>
};
const DEEP = 48;
/** 同じ関数が包みの中でこの回数だけ入れ子になったら、それより深いところは元の処理だけを呼ぶ */
export const REENTRY_LIMIT = 20;
const chain: string[] = [];

/** 輪を断ったようす（診断用） */
export const reentryState = {
    /** 元の処理だけを呼んだ回数 */
    bypassed: 0,
    /** 断った関数（最初の 8 個） */
    methods: [] as string[]
};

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

/** パッチがエラーを受け止めたときに知らせる先（送信の記録が、記録を残すのに使う） */
const errorListeners = new Set<(title: string, err: unknown) => void>();
export function onPatchError(listener: (title: string, err: unknown) => void) {
    errorListeners.add(listener);
    return () => { errorListeners.delete(listener); };
}

/** 包んだ関数の入れ子が DEEP 段を超えたときに知らせる先（1 回だけ） */
const deepListeners = new Set<(title: string, stack: string) => void>();
export function onPatchDeep(listener: (title: string, stack: string) => void) {
    deepListeners.add(listener);
    return () => { deepListeners.delete(listener); };
}

function notify<A extends unknown[]>(listeners: Set<(...args: A) => void>, ...args: A) {
    for (const listener of listeners) {
        try { listener(...args); } catch { }
    }
}

// ---- 呼び出しが深すぎるエラー（スタックあふれ） ----

/** 呼び出しが深すぎるエラーのようす（診断用） */
export const overflowState = {
    /** 包みを通った回数（1 つのエラーが外へ出るまでに通った包みの数を足したもの） */
    passed: 0,
    /** 最初のエラー */
    first: undefined as unknown,
    /** 最初に通った包みの関数 */
    method: "",
    /** そのときの包みの入れ子の段数 */
    depth: 0,
    /** ログと記録を残したか */
    reported: false
};
let reportPending = false;
let reportFrozen = false;
let reportTries = 0;
let reportTimer = false;

/**
 * 呼び出しが深すぎるエラーか（やり直しても同じことになるので受け止めない）。
 * ほかの RangeError（時間帯の名前が正しくない・配列の長さがおかしいなど）は、これまでどおり受け止める。
 * 見分ける途中でまたあふれたら、深すぎるものとみなす
 */
export function isStackOverflow(err: unknown) {
    try {
        return err instanceof RangeError && /call stack|stack depth|too much recursion/i.test(err.message);
    } catch {
        return true;
    }
}

/** あふれている最中に呼ぶ。覚えるだけ（文字列を作らない） */
function noteOverflow(method: string, err: unknown) {
    overflowState.passed++;
    if (overflowState.first !== undefined) return;
    overflowState.first = err;
    overflowState.method = method;
    overflowState.depth = chain.length;
    holdCrumbs();
    reportPending = true;
}

/** 同じ関数が包みの中で入れ子になりすぎた（関数ごとに 1 回だけ知らせる） */
function noteReentry(method: string) {
    if (reentryState.methods.length >= 8) return;
    reentryState.methods.push(method);
    try {
        const stack = String(new Error("輪を断った").stack ?? "").slice(0, 60000);
        notify(deepListeners, `同じ関数（${method}）が包みの中で ${REENTRY_LIMIT} 回入れ子になったので、深いところは Nexcord の処理を飛ばした：${squeeze(chain)}`, stack);
    } catch { }
}

/** 浅いところで、ログと記録を残す。失敗したら（まだ深いなど）あとでもう一度 */
function reportOverflow() {
    if (!reportPending) return;
    reportPending = false;
    try {
        const err = overflowState.first;
        const text = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        const title = `呼び出しが深すぎるエラー（${overflowState.method} の包みで気づいた・包みの入れ子 ${overflowState.depth} 段） ${text}`;
        if (!reportFrozen) {
            reportFrozen = true;
            freezeCrumbs(title);
        }
        log("error", title);
        notify(errorListeners, title, err);
        overflowState.reported = true;
    } catch {
        reportPending = true;
        if (reportTries++ < 5 && !reportTimer) {
            try {
                reportTimer = true;
                setTimeout(() => { reportTimer = false; reportOverflow(); }, 0);
            } catch {
                reportTimer = false;
            }
        }
    }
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

/**
 * instead パッチを 1 つ、次の関数（next）につなぐ。
 * ループの中でアロー関数を作ると、Discord の Hermes ではつなぎ先がみな最後のものになり、
 * パッチが自分を呼び続ける（v0.0.41 までの送信できない原因）。関数の引数は呼ぶたびに新しいので、ここで作る。
 */
function linkInstead(method: string, hook: InsteadHook, next: AnyFn): AnyFn {
    return (...a: any[]) => {
        try {
            return hook(a, next);
        } catch (err) {
            // 呼び出しが深すぎるエラーは、やり直すと倍々に増えて固まるので、そのまま外へ
            if (isStackOverflow(err)) throw err;
            const key = `${method}：${err instanceof Error ? err.name : typeof err}`;
            const n = patchDepthState.caught[key] ?? 0;
            patchDepthState.caught[key] = n + 1;
            if (n === 0) {
                const title = `instead パッチ（${method}）で ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`;
                freezeCrumbs(title);
                log("error", `instead パッチ（${method}）でエラー`, err);
                notify(errorListeners, title, err);
            }
            return next(...a);
        }
    };
}

function getState(target: any, method: string): PatchState {
    const current = target[method];
    if (typeof current !== "function") throw new TypeError(`${method} は関数ではありません`);
    const existing: PatchState | undefined = current[STATE];
    if (existing) return existing;

    const state: PatchState = { original: current, before: new Set(), after: new Set(), instead: [], active: 0 };
    const patched = function (this: unknown, ...args: any[]) {
        if (state.active >= REENTRY_LIMIT) {
            reentryState.bypassed++;
            if (!reentryState.methods.includes(method)) noteReentry(method);
            return state.original.apply(this, args);
        }
        state.active++;
        chain.push(method);
        crumb(method, chain.length);
        if (chain.length > patchDepthState.max) {
            patchDepthState.max = chain.length;
            if (chain.length >= DEEP && !patchDepthState.deep) {
                try {
                    patchDepthState.deep = squeeze(chain);
                    patchDepthState.stack = String(new Error("深い呼び出し").stack ?? "").slice(0, 60000);
                    notify(deepListeners, `包んだ関数の入れ子が ${DEEP} 段を超えた：${patchDepthState.deep}`, patchDepthState.stack);
                } catch { }
            }
        }
        try {
            for (const hook of state.before) {
                try {
                    const replaced = hook(args);
                    if (Array.isArray(replaced)) args = replaced;
                } catch (err) {
                    if (isStackOverflow(err)) throw err;
                    log("error", `before パッチ（${method}）でエラー`, err);
                }
            }

            let result: any;
            if (!state.instead.length) {
                result = state.original.apply(this, args);
            } else {
                const self = this;
                // つなぎは linkInstead で作る（ループの中で関数を作らない。ファイルの頭の説明を参照）
                let call: AnyFn = (...a: any[]) => state.original.apply(self, a);
                for (const hook of state.instead) call = linkInstead(method, hook, call);
                result = call(...args);
            }

            for (const hook of state.after) {
                try {
                    const replaced = hook(args, result);
                    if (replaced !== undefined) result = replaced;
                } catch (err) {
                    if (isStackOverflow(err)) throw err;
                    log("error", `after パッチ（${method}）でエラー`, err);
                }
            }
            return result;
        } catch (err) {
            if (isStackOverflow(err)) noteOverflow(method, err);
            throw err;
        } finally {
            chain.pop();
            state.active--;
            if (reportPending && chain.length === 0) reportOverflow();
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

/** テスト用：呼び出しが深すぎるエラーのようすを消す */
export function resetOverflowForTesting() {
    overflowState.passed = 0;
    overflowState.first = undefined;
    overflowState.method = "";
    overflowState.depth = 0;
    overflowState.reported = false;
    reportPending = false;
    reportFrozen = false;
    reportTries = 0;
    reportTimer = false;
    patchDepthState.max = 0;
    patchDepthState.deep = "";
    patchDepthState.stack = "";
    patchDepthState.caught = {};
    reentryState.bypassed = 0;
    reentryState.methods = [];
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

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 包み方：instead のパッチでエラーが出たときの扱い、呼び出しが深すぎるエラーの扱い、入れ子の深さを残すこと

import assert from "node:assert/strict";
import { test } from "node:test";

import { after, before, crowdedPatches, instead, onPatchDeep, onPatchError, overflowState, patchCount, patchDepthState, REENTRY_LIMIT, reentryState, resetOverflowForTesting, squeeze } from "../src/js/api/patcher";
import { crumbState, resetCrumbsForTesting } from "../src/js/lib/crumbs";

function quietly<T>(fn: () => T): T {
    const errorLog = console.error;
    console.error = () => { };
    try {
        return fn();
    } finally {
        console.error = errorLog;
    }
}

test("パッチでエラーが出たら、ログは 1 回だけにして元の処理で続け、受け止めた数を残す", () => {
    resetOverflowForTesting();
    let calls = 0;
    const target = { deep() { calls++; return "ok"; } };
    const off = instead(target, "deep", () => { throw new TypeError("こわれた"); });
    const logged: unknown[] = [];
    const errorLog = console.error;
    console.error = (...a: unknown[]) => { logged.push(a[0]); };
    try {
        assert.equal(target.deep(), "ok");
        assert.equal(target.deep(), "ok");
    } finally {
        console.error = errorLog;
    }
    assert.equal(calls, 2);
    assert.equal(patchDepthState.caught["deep：TypeError"], 2);
    assert.equal(logged.length, 1, "ログは 1 回だけ");
    assert.ok(String(logged[0]).includes("instead パッチ（deep）でエラー"));
    off();
});

test("呼び出しが深すぎるエラーは、どの包みでもやり直さずに外へ出し、いちばん外まで戻ってから 1 回だけ知らせる", () => {
    resetOverflowForTesting();
    resetCrumbsForTesting();
    let calls = 0;
    const target: { walk(n: number): number; } = {
        walk(n: number): number {
            calls++;
            if (n <= 0) throw new RangeError("Maximum call stack size exceeded (native stack depth)");
            return 1 + target.walk(n - 1);
        }
    };
    // 2 重に包む（v0.0.40 では、包みの数と段数に応じて、やり直しが倍々に増えた）
    const offs = [instead(target, "walk", (args, original) => original(...args)), instead(target, "walk", (args, original) => original(...args))];
    const heard: string[] = [];
    const offListener = onPatchError(title => heard.push(title));
    quietly(() => assert.throws(() => target.walk(15), RangeError));
    assert.equal(calls, 16, "元の処理をやり直していない");
    assert.equal(overflowState.passed, 16);
    assert.equal(overflowState.depth, 16);
    assert.equal(overflowState.reported, true);
    assert.equal(heard.length, 1);
    assert.match(heard[0], /^呼び出しが深すぎるエラー（walk の包みで気づいた・包みの入れ子 16 段） RangeError: Maximum call stack/);
    assert.equal(crumbState.held, false, "直前の処理の記録を戻した");
    assert.equal(crumbState.frozen[0].list.at(-1)?.depth, 16, "エラーの直前（いちばん深いところ）の並びを残した");
    // 2 回目のエラーは数えるだけ
    quietly(() => assert.throws(() => target.walk(3), RangeError));
    assert.equal(heard.length, 1);
    assert.equal(overflowState.passed, 20);
    for (const off of offs) off();
    offListener();
});

test("ほかの RangeError（時間帯の名前が正しくないなど）は、これまでどおり受け止めて元の処理で続ける", () => {
    resetOverflowForTesting();
    const target = { when() { return "元"; } };
    const off = instead(target, "when", () => new Date(0).toLocaleString("ja-JP", { timeZone: "Nowhere/Nothing" }));
    assert.equal(quietly(() => target.when()), "元");
    assert.equal(overflowState.passed, 0);
    assert.equal(patchDepthState.caught["when：RangeError"], 1);
    off();
});

test("before と after のパッチの中の、呼び出しが深すぎるエラーも、受け止めずに外へ出す", () => {
    resetOverflowForTesting();
    const target = { f() { return 1; }, g() { return 2; } };
    const offB = before(target, "f", () => { throw new RangeError("Maximum call stack size exceeded"); });
    const offA = after(target, "g", () => { throw new RangeError("Maximum call stack size exceeded"); });
    quietly(() => {
        assert.throws(() => target.f(), RangeError);
        assert.throws(() => target.g(), RangeError);
    });
    assert.equal(overflowState.passed, 2);
    offB();
    offA();
});

/** 4 つの関数が順に呼び合う（1 つの関数の入れ子は 20 回より浅いまま、全体は深くなる） */
function cycle() {
    const t: Record<string, (n: number) => number> = {};
    for (let i = 0; i < 4; i++) t[`w${i}`] = (n: number) => n <= 0 ? 0 : 1 + t[`w${(i + 1) % 4}`](n - 1);
    const offs = Object.keys(t).map(key => instead(t, key, (args, original) => original(...args)));
    return { t, off: () => { for (const off of offs) off(); } };
}

test("包んだ関数の入れ子が 48 段を超えたら、あふれる前に 1 回だけ知らせる", () => {
    resetOverflowForTesting();
    const heard: { title: string; stack: string; }[] = [];
    const offListener = onPatchDeep((title, stack) => heard.push({ title, stack }));
    const { t, off } = cycle();
    assert.equal(t.w0(70), 70);
    assert.equal(t.w0(70), 70);
    assert.equal(heard.length, 1);
    assert.match(heard[0].title, /^包んだ関数の入れ子が 48 段を超えた：w0 › w1 › w2 › w3 › w0/);
    assert.match(heard[0].stack, /深い呼び出し/);
    assert.equal(reentryState.bypassed, 0, "1 つの関数は 20 回より浅いので、飛ばしていない");
    off();
    offListener();
});

test("包んだ関数の入れ子が深くなったら、その並びを残す", () => {
    resetOverflowForTesting();
    const { t, off } = cycle();
    assert.equal(t.w0(60), 60);
    assert.ok(patchDepthState.max >= 60, `深さ ${patchDepthState.max}`);
    assert.match(patchDepthState.deep, /^w0 › w1 › w2 › w3 › /);
    off();
    const target = { walk() { return 0; } };
    const offWalk = instead(target, "walk", (args, original) => original(...args));
    assert.deepEqual(patchCount(target, "walk"), { instead: 1, before: 0, after: 0 });
    offWalk();
    assert.equal(patchCount(target, "walk"), undefined, "外したら元に戻る");
});

test("パッチが多く重なった関数を挙げる", () => {
    const target = { f() { return 1; } };
    const offs = [1, 2, 3, 4].map(() => instead(target, "f", (args, original) => original(...args)));
    assert.ok(crowdedPatches().some(line => line.startsWith("f（instead 4")), crowdedPatches().join(" / "));
    for (const off of offs) off();
    assert.ok(!crowdedPatches().some(line => line.startsWith("f（")));
});

test("続いた同じ名前はまとめ、長い並びは間を省く", () => {
    assert.equal(squeeze(["a", "b", "b", "b", "c"]), "a › b ×3 › c");
    const long = Array.from({ length: 30 }, (_, i) => `f${i}`);
    assert.match(squeeze(long, 6), /^f0 › f1 › f2 › …24 個… › f27 › f28 › f29$/);
});

test("包みの処理が同じ関数を呼び返して輪になったら、20 回目より深いところは元の処理だけを呼んで輪を断つ", () => {
    resetOverflowForTesting();
    const heard: string[] = [];
    const offListener = onPatchDeep(title => heard.push(title));
    const target: { f(n: number): number; } = { f(n: number) { return n; } };
    // 包みの処理が、終わりなく自分を呼び返す（Nexcord の処理が輪を作る形）
    const off = instead(target, "f", args => target.f(args[0] + 1));
    assert.equal(target.f(0), REENTRY_LIMIT);
    assert.equal(target.f(0), REENTRY_LIMIT, "2 回目も同じ");
    assert.equal(reentryState.bypassed, 2);
    assert.deepEqual(reentryState.methods, ["f"]);
    assert.equal(heard.length, 1);
    assert.match(heard[0], /^同じ関数（f）が包みの中で 20 回入れ子になったので、深いところは Nexcord の処理を飛ばした：f ×20$/);
    off();
    offListener();
});

test("ふつうの入れ子（同じ関数が 20 回より浅い）では、包みの処理を飛ばさない", () => {
    resetOverflowForTesting();
    const target: { walk(n: number): number; } = { walk(n: number): number { return n <= 0 ? 0 : 1 + target.walk(n - 1); } };
    let hooked = 0;
    const off = instead(target, "walk", (args, original) => { hooked++; return original(...args); });
    assert.equal(target.walk(REENTRY_LIMIT - 1), REENTRY_LIMIT - 1);
    assert.equal(hooked, REENTRY_LIMIT);
    assert.equal(reentryState.bypassed, 0);
    off();
});

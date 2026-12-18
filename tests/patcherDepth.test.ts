/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 包み方：instead のパッチでエラーが出ても元の処理を 2 回呼ばないこと、入れ子の深さを残すこと

import assert from "node:assert/strict";
import { test } from "node:test";

import { crowdedPatches, instead, patchCount, patchDepthState, squeeze } from "../src/js/api/patcher";

test("元の処理の中で出たエラーは、呼び直さずにそのまま外へ出す", () => {
    let calls = 0;
    const target = { send(_x: number) { calls++; throw new Error("元の処理のエラー"); } };
    const off = instead(target, "send", (args, original) => original(...args));
    assert.throws(() => target.send(1), /元の処理のエラー/);
    assert.equal(calls, 1, "元の処理は 1 回だけ");
    off();
});

test("パッチ自身が元の処理を呼ぶ前に失敗したときは、元の処理で続ける", () => {
    let calls = 0;
    const target = { send(x: number) { calls++; return x * 2; } };
    const off = instead(target, "send", () => { throw new Error("パッチの失敗"); });
    const logged: unknown[] = [];
    const errorLog = console.error;
    console.error = (...a: unknown[]) => { logged.push(a[0]); };
    try {
        assert.equal(target.send(4), 8);
    } finally {
        console.error = errorLog;
    }
    assert.equal(calls, 1);
    assert.ok(String(logged[0]).includes("instead パッチ（send）でエラー"));
    off();
});

test("呼び出しが深すぎるエラーは呼び直さない", () => {
    let calls = 0;
    const target = { send() { calls++; return "ok"; } };
    const off = instead(target, "send", () => { throw new RangeError("Maximum call stack size exceeded"); });
    assert.throws(() => target.send(), RangeError);
    assert.equal(calls, 0);
    off();
});

test("包んだ関数の入れ子が深くなったら、その並びを残す", () => {
    const target: { walk(n: number): number; } = { walk(n: number): number { return n <= 0 ? 0 : 1 + target.walk(n - 1); } };
    const off = instead(target, "walk", (args, original) => original(...args));
    assert.equal(target.walk(60), 60);
    assert.ok(patchDepthState.max >= 60, `深さ ${patchDepthState.max}`);
    assert.match(patchDepthState.deep, /^walk ×\d+$/);
    assert.deepEqual(patchCount(target, "walk"), { instead: 1, before: 0, after: 0 });
    off();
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

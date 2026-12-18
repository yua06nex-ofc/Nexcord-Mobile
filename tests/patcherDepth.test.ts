/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 包み方：instead のパッチでエラーが出ても元の処理を 2 回呼ばないこと、入れ子の深さを残すこと

import assert from "node:assert/strict";
import { test } from "node:test";

import { crowdedPatches, instead, patchCount, patchDepthState, squeeze } from "../src/js/api/patcher";

test("パッチでエラーが出たら、ログは 1 回だけにして元の処理で続け、受け止めた数を残す", () => {
    let calls = 0;
    const target = { deep() { calls++; return "ok"; } };
    const off = instead(target, "deep", () => { throw new RangeError("Maximum call stack size exceeded (native stack depth)"); });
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
    assert.equal(patchDepthState.caught["deep：RangeError"], 2);
    assert.equal(logged.length, 1, "ログは 1 回だけ");
    assert.ok(String(logged[0]).includes("instead パッチ（deep）でエラー"));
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

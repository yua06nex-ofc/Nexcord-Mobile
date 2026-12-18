/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 直前に動いた処理の記録：古い順に並べ、繰り返しをまとめ、エラーの瞬間の並びを取っておく

import assert from "node:assert/strict";
import { test } from "node:test";

import { instead, onPatchError } from "../src/js/api/patcher";
import { crumb, crumbState, formatCrumbs, freezeCrumbs, recentCrumbs, resetCrumbsForTesting } from "../src/js/lib/crumbs";

test("古い順に並べ、400 件を超えたら古いものから消える", () => {
    resetCrumbsForTesting();
    for (let i = 0; i < 450; i++) crumb(`f${i}`, i % 5);
    const list = recentCrumbs();
    assert.equal(list.length, 400);
    assert.deepEqual(list[0], { name: "f50", depth: 0 });
    assert.deepEqual(list.at(-1), { name: "f449", depth: 4 });
});

test("繰り返しはまとめて、深さの幅を添える", () => {
    const list = [
        { name: "操作 DRAFT_SAVE", depth: 0 },
        ...Array.from({ length: 30 }, (_, i) => [{ name: "gradientPreset", depth: 2 * i + 1 }, { name: "resolveSemanticColor", depth: 2 * i + 2 }]).flat(),
        { name: "読込 X.tsx", depth: 3 }
    ];
    assert.deepEqual(formatCrumbs(list), [
        "操作 DRAFT_SAVE（深さ 0）",
        "[gradientPreset › resolveSemanticColor] ×30（深さ 1→60）",
        "読込 X.tsx（深さ 3）"
    ]);
    const many = Array.from({ length: 50 }, (_, i) => ({ name: `g${i}`, depth: 1 }));
    const lines = formatCrumbs(many, 10);
    assert.equal(lines[0], "…古い 40 行を省略");
    assert.equal(lines.at(-1), "g49（深さ 1）");
});

test("包みがエラーを受け止めたら、その瞬間の並びを取っておき、知らせる", () => {
    resetCrumbsForTesting();
    const heard: string[] = [];
    const off = onPatchError(title => heard.push(title));
    const target = { send() { return "ok"; } };
    const unpatch = instead(target, "send", () => { throw new RangeError("Maximum call stack size exceeded (native stack depth)"); });
    const errorLog = console.error;
    console.error = () => { };
    try {
        assert.equal(target.send(), "ok");
    } finally {
        console.error = errorLog;
    }
    assert.match(heard[0], /^instead パッチ（send）で RangeError: Maximum call stack size exceeded/);
    assert.equal(crumbState.atError.at(-1)?.name, "send");
    // 2 回目以降は上書きしない
    freezeCrumbs("あとのエラー");
    assert.match(crumbState.errorTitle, /^instead パッチ（send）/);
    unpatch();
    off();
});

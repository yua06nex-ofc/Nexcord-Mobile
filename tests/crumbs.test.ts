/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 直前に動いた処理の記録：古い順に並べ、繰り返しをまとめ、エラーの瞬間の並びを取っておく

import assert from "node:assert/strict";
import { test } from "node:test";

import { instead, onPatchError } from "../src/js/api/patcher";
import { crumb, crumbState, formatCrumbs, freezeCrumbs, holdCrumbs, recentCrumbs, resetCrumbsForTesting, watchCrumbs } from "../src/js/lib/crumbs";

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
    const unpatch = instead(target, "send", () => { throw new TypeError("こわれた"); });
    const errorLog = console.error;
    console.error = () => { };
    try {
        assert.equal(target.send(), "ok");
    } finally {
        console.error = errorLog;
    }
    assert.match(heard[0], /^instead パッチ（send）で TypeError: こわれた/);
    assert.equal(crumbState.atError.at(-1)?.name, "send");
    // 2 回目以降は足すだけ（最初のものは上書きしない。3 回まで）
    freezeCrumbs("あとのエラー");
    freezeCrumbs("3 つめ");
    freezeCrumbs("4 つめ");
    assert.match(crumbState.errorTitle, /^instead パッチ（send）/);
    assert.deepEqual(crumbState.frozen.map(f => f.title.slice(0, 6)), ["instea", "あとのエラー", "3 つめ"]);
    unpatch();
    off();
});

test("止めている間は書き足さず、写したら戻す", () => {
    resetCrumbsForTesting();
    crumb("a", 1);
    holdCrumbs();
    crumb("b", 2);
    assert.equal(crumbState.held, true);
    assert.deepEqual(recentCrumbs().map(c => c.name), ["a"]);
    freezeCrumbs("あふれた");
    assert.equal(crumbState.held, false);
    crumb("c", 1);
    assert.deepEqual(recentCrumbs().map(c => c.name), ["a", "c"]);
    assert.deepEqual(crumbState.frozen[0].list.map(c => c.name), ["a"]);
});

test("見張っている間は、決まった数ごとに知らせる", () => {
    resetCrumbsForTesting();
    let heard = 0;
    watchCrumbs(100, () => { heard++; });
    for (let i = 0; i < 350; i++) crumb("x", 1);
    assert.equal(heard, 3);
    watchCrumbs(0);
    for (let i = 0; i < 350; i++) crumb("x", 1);
    assert.equal(heard, 3);
});

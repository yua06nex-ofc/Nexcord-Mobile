/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 入力欄の後ろのガラス：描く箱の大きさの判断・Liquid Glass 風の色・診断の行

import assert from "node:assert/strict";
import { test } from "node:test";

import { glassReport, glassState } from "../src/js/theme/glassState";
import { glassFits, MAX_GLASS_HEIGHT } from "../src/js/ui/ChatGlass";
import { liquidGlassColors } from "../src/js/ui/LiquidGlass";

test("すりガラスは入力欄くらいの高さの箱にだけ描く", () => {
    assert.equal(glassFits(0), false, "まだ測っていない");
    assert.equal(glassFits(96), true, "入力欄と Mirei のバー");
    assert.equal(glassFits(MAX_GLASS_HEIGHT), true);
    assert.equal(glassFits(MAX_GLASS_HEIGHT + 1), false, "画面の大きな部分は入力欄ではない");
});

test("診断に、ぼかしの部品と箱の大きさを出す", () => {
    glassState.blur = "見つけた";
    glassState.size = "390×96";
    glassState.renders = 2;
    glassState.skipped = "";
    glassState.native = 0;
    assert.equal(glassReport(), "  ガラス: tweak が古い（Liquid Glass 風）・頼んだ 0 回 / 入力欄：ぼかしの部品 見つけた / 描いた 2 回 / 箱の大きさ 390×96");
    glassState.skipped = "箱が高すぎる（500）";
    assert.match(glassReport(), /描かなかったわけ 箱が高すぎる（500）$/);
});

test("Liquid Glass 風の色：地はほとんど透明、縁は上が明るく下が暗い。clear はよりすき通る", () => {
    const alpha = (color: string) => Number(/([\d.]+)\)$/.exec(color)![1]);
    const regular = liquidGlassColors("#ff8fb8");
    const clear = liquidGlassColors("#ff8fb8", "clear");
    assert.ok(alpha(regular.body) <= 0.1, "地はすき通る");
    assert.ok(alpha(regular.rimTop) > alpha(regular.rimSide) && alpha(regular.rimSide) > alpha(regular.rimBottom), "光は上から");
    assert.ok(alpha(clear.body) < alpha(regular.body) && alpha(clear.rimTop) < alpha(regular.rimTop));
    assert.equal(regular.sheen.length, 4);
    assert.ok(alpha(regular.sheen[0]) > alpha(regular.sheen[2]), "つやは上が強い");
});

test("画面の下の帯は、入力欄が画面の下にあるときだけ、隙間の高さで描く", async () => {
    const { footHeight, MAX_FOOT } = await import("../src/js/ui/ChatGlass");
    assert.equal(footHeight(34, 1), 34, "ホームバーの分の隙間を埋める");
    assert.equal(footHeight(34, 0), 0, "入力欄が出ていなければ描かない");
    assert.equal(footHeight(-1, 1), 0, "まだ測っていなければ描かない");
    assert.equal(footHeight(0, 1), 0, "隙間がなければ描かない");
    assert.equal(footHeight(MAX_FOOT + 1, 1), 0, "大きすぎる隙間（入力欄が画面の下にない）では描かない");
});

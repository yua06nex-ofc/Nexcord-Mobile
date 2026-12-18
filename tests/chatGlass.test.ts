/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 入力欄の後ろのすりガラス：描く箱の大きさの判断と、診断の行

import assert from "node:assert/strict";
import { test } from "node:test";

import { glassReport, glassState } from "../src/js/theme/glassState";
import { glassFits, MAX_GLASS_HEIGHT } from "../src/js/ui/ChatGlass";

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
    assert.equal(glassReport(), "  入力欄のガラス: ぼかしの部品 見つけた / 描いた 2 回 / 箱の大きさ 390×96");
    glassState.skipped = "箱が高すぎる（500）";
    assert.match(glassReport(), /描かなかったわけ 箱が高すぎる（500）$/);
});

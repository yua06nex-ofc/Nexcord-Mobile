/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// チャットの見た目：メンションされた行の左の線と地を、テーマのアクセントにそろえる。

import assert from "node:assert/strict";
import { test } from "node:test";

import { isMentionAmber, nativeColorInt, recolorHighlight } from "../src/js/theme/chatRows";

const AMBER = 0xfff0b232;

test("色を 0xAARRGGBB の数にする", () => {
    assert.equal(nativeColorInt("#f0b232"), AMBER);
    assert.equal(nativeColorInt("rgba(255, 0, 0, 0.5)"), 0x80ff0000);
    assert.equal(nativeColorInt("だめ"), undefined);
});

test("Discord のメンションの黄色だけを見分ける", () => {
    assert.ok(isMentionAmber(AMBER));
    assert.ok(isMentionAmber("#f0b232"));
    assert.ok(isMentionAmber("#faa81a"));
    assert.ok(!isMentionAmber("#da373c"), "自動モデレーションの赤は変えない");
    assert.ok(!isMentionAmber("#5865f2"));
    assert.ok(!isMentionAmber("#3a3a3a"), "灰色は変えない");
    assert.ok(!isMentionAmber(undefined));
});

test("メンションの行の線と地を、元と同じ形（数か文字）でアクセントにする", () => {
    const numbers = recolorHighlight({ backgroundColor: 0x1af0b232, gutterColor: AMBER }, "#ff8fb1", "rgba(255, 143, 177, 0.13)");
    assert.deepEqual(numbers, { backgroundColor: 0x21ff8fb1, gutterColor: 0xffff8fb1 });
    const strings = recolorHighlight({ backgroundColor: "#f0b2321a", gutterColor: "#f0b232", other: 1 }, "#ff8fb1", "rgba(255, 143, 177, 0.13)");
    assert.deepEqual(strings, { backgroundColor: "#ff8fb121", gutterColor: "#ff8fb1", other: 1 });
    const original = { backgroundColor: "#da373c1a", gutterColor: "#da373c" };
    assert.equal(recolorHighlight(original, "#ff8fb1", "rgba(255, 143, 177, 0.13)"), undefined, "赤の行は変えない");
    assert.equal(recolorHighlight({ gutterColor: { r: 1 } }, "#ff8fb1", "#000000"), undefined, "形が分からなければ変えない");
    assert.equal(recolorHighlight(null, "#ff8fb1", "#000000"), undefined);
    const noBackground = recolorHighlight({ gutterColor: AMBER }, "#ff8fb1", "rgba(255, 143, 177, 0.13)");
    assert.deepEqual(noBackground, { gutterColor: 0xffff8fb1 }, "地の項目がなければ足さない");
});

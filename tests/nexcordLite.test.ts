/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 軽量モード：tweak の返事の読み方と、量・時間の書き方

import assert from "node:assert/strict";
import { test } from "node:test";

import { ago, megabytes, trimRecord } from "../src/js/plugins/nexcordLite/memory";

const MB = 1048576;

test("MB の書き方", () => {
    assert.equal(megabytes(0), "0 MB");
    assert.equal(megabytes(412.4 * MB), "412 MB");
    assert.equal(megabytes(2048 * MB), "2,048 MB");
    assert.equal(megabytes(null), "測れません");
    assert.equal(megabytes(-1), "測れません");
    assert.equal(megabytes(Number.NaN), "測れません");
});

test("tweak の返事から記録を取り出す", () => {
    assert.deepEqual(trimRecord({ ok: true, before: 500 * MB, after: 200 * MB, freed: 300 * MB, at: 1, background: true }),
        { before: 500 * MB, after: 200 * MB, freed: 300 * MB, at: 1, background: true });
    assert.equal(trimRecord({ ok: true, before: 1, after: 1, freed: 0, at: 5 })?.background, false);
    assert.equal(trimRecord({ ok: false, error: "wait" }), null);
    assert.equal(trimRecord({ before: "1", after: 1, freed: 1, at: 1 }), null);
    assert.equal(trimRecord(undefined), null);
    assert.equal(trimRecord("x"), null);
});

test("何分前の書き方", () => {
    const now = 10 * 24 * 3600_000;
    assert.equal(ago(now - 20_000, now), "たった今");
    assert.equal(ago(now - 3 * 60_000, now), "3 分前");
    assert.equal(ago(now - 2 * 3600_000, now), "2 時間前");
    assert.equal(ago(now - 3 * 24 * 3600_000, now), "3 日前");
    assert.equal(ago(now + 60_000, now), "たった今", "時計がずれていても負にしない");
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// NexcordNoPromos：宣伝のお知らせの見分け方と、候補の並びから外す処理

import assert from "node:assert/strict";
import { test } from "node:test";

import { contentEnumOf, createFilter, isContentEnum, isPromo } from "../src/js/plugins/nexcordNoPromos/promo";

/** TypeScript の数の enum と同じ、逆引きのある形 */
function makeEnum(list: string[]) {
    const e: Record<string | number, unknown> = {};
    list.forEach((name, i) => {
        e[name] = i;
        e[i] = name;
    });
    return e;
}

const NAMES = makeEnum(["CLIENT_THEMES_COACHMARK", "NAGBAR_NOTICE_DOWNLOAD", "PREMIUM_GIFTING_INTENT", "GUILD_HEADER_INVITE", "SHOP_MARKETING_COACHMARK", "ORB_BALANCE_TOOLTIP", "VOICE_PANEL_TIP"]);

test("お知らせの一覧の見分け方", () => {
    assert.ok(isContentEnum(NAMES));
    assert.ok(!isContentEnum({ CLIENT_THEMES_COACHMARK: 3 }), "逆引きがないものは違う");
    assert.ok(!isContentEnum(null));
    assert.equal(contentEnumOf({ DismissibleContent: NAMES }), NAMES);
    assert.equal(contentEnumOf({ default: NAMES }), NAMES);
    assert.equal(contentEnumOf(NAMES), NAMES);
    assert.equal(contentEnumOf({ other: 1 }), undefined);
});

test("宣伝かどうか", () => {
    assert.ok(isPromo(NAMES, 0), "テーマのコーチマーク");
    assert.ok(isPromo(NAMES, 2), "ギフト");
    assert.ok(isPromo(NAMES, 4), "ショップ");
    assert.ok(isPromo(NAMES, 5), "オーブ");
    assert.ok(!isPromo(NAMES, 1));
    assert.ok(!isPromo(NAMES, 3));
    assert.ok(!isPromo(NAMES, 6));
    assert.ok(!isPromo(NAMES, 99), "知らない数");
    assert.ok(!isPromo(undefined, 0), "一覧がまだないとき");
});

test("候補の並びから外す", () => {
    const hidden: string[] = [];
    const filter = createFilter(name => hidden.push(name));
    const plain = [1, 3, 6];
    assert.equal(filter(NAMES, plain), plain, "外すものがなければ同じ配列");
    const first = filter(NAMES, [0, 1, 2, 6]);
    assert.deepEqual(first, [1, 6]);
    assert.deepEqual(hidden, ["CLIENT_THEMES_COACHMARK", "PREMIUM_GIFTING_INTENT"]);
    assert.equal(filter(NAMES, [0, 1, 2, 6]), first, "同じ中身なら同じ配列を返す");
    assert.deepEqual(filter(NAMES, [0, 4]), []);
    const untouched = [0];
    assert.equal(filter(undefined, untouched), untouched, "一覧がまだないときは触らない");
    const notArray = { a: 1 };
    assert.equal(filter(NAMES, notArray), notArray);
});

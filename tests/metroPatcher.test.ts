/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { after, before, instead } from "../src/js/api/patcher";
import { byName, countInitialized, find, findAll, findByProps, findByStoreName, setRegistryForTesting } from "../src/js/metro";

function Profile() { return null; }
const memoProfile = { $$typeof: Symbol.for("react.memo"), type: function UserCard() { return null; } };

test("metro: 初期化済みのモジュールだけから探す", () => {
    setRegistryForTesting(new Map<unknown, any>([
        [0, { isInitialized: true, publicModule: { exports: { createElement() { }, useState() { } } } }],
        [1, { isInitialized: false, publicModule: { exports: { sendMessage() { } } } }],
        [2, { isInitialized: true, publicModule: { exports: { default: Profile } } }],
        [3, { isInitialized: true, publicModule: { exports: { default: memoProfile } } }],
        [4, { isInitialized: true, publicModule: { exports: { getName: () => "UserStore", getCurrentUser() { } } } }],
        [5, { isInitialized: true, hasError: true, publicModule: { exports: { sendMessage() { } } } }],
        [6, { isInitialized: true, publicModule: { exports: { get boom() { throw new Error("x"); } } } }]
    ]));

    assert.ok(findByProps("createElement", "useState"));
    assert.equal(findByProps("sendMessage"), undefined);
    assert.equal(find(byName("Profile")), Profile);
    assert.equal(find(byName("UserCard")), memoProfile);
    assert.equal(findByStoreName("UserStore").getName(), "UserStore");
    assert.equal(findAll(m => typeof m.boom !== "undefined").length, 0);
    assert.equal(countInitialized(), 6);
    setRegistryForTesting(null);
    assert.equal(findByProps("createElement"), undefined);
});

test("metro: オブジェクト形式の一覧にも対応する", () => {
    setRegistryForTesting({ 10: { isInitialized: true, publicModule: { exports: { a: 1, b: 2 } } } });
    assert.deepEqual(findByProps("a", "b"), { a: 1, b: 2 });
    setRegistryForTesting(null);
});

test("patcher: before / after / instead を重ねて、どの順でも外せる", () => {
    const obj = {
        base: 10,
        add(this: { base: number; }, x: number) { return this.base + x; }
    };
    const original = obj.add;

    const un1 = before(obj, "add", args => [args[0] * 2]);
    assert.equal(obj.add(1), 12);
    const un2 = after(obj, "add", (_args, result) => result + 100);
    assert.equal(obj.add(1), 112);
    const un3 = instead(obj, "add", (args, orig) => orig(...args) * -1);
    assert.equal(obj.add(1), 88);

    un2();
    assert.equal(obj.add(1), -12);
    un1();
    assert.equal(obj.add(1), -11);
    un3();
    assert.equal(obj.add, original);
    assert.equal(obj.add(1), 11);
});

test("patcher: パッチの中で例外が出ても元の処理は動く", () => {
    const obj = { twice: (x: number) => x * 2 };
    const un1 = before(obj, "twice", () => { throw new Error("before"); });
    const un2 = after(obj, "twice", () => { throw new Error("after"); });
    const un3 = instead(obj, "twice", () => { throw new Error("instead"); });
    assert.equal(obj.twice(4), 8);
    un1(); un2(); un3();
});

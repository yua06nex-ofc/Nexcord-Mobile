/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// tweak からの返事の予備の道（NSUserDefaults の nexcord.results）と、進み具合（nexcord.trace）。
// v0.0.34 の実機で、写真を選んでも返事が JS に届かず「写真を選んでいます…」のままになったため。

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { cancelTweakRequests, handleNativeResult, nativeState, requestTweak, resetCommandsForTesting, tweakHas, tweakTrace } from "../src/js/native/commands";

const g = globalThis as any;
const written: any[] = [];
const defaults: Record<string, unknown> = {};
let reads = 0;

beforeEach(() => {
    written.length = 0;
    for (const key of Object.keys(defaults)) delete defaults[key];
    reads = 0;
    // 同じ部品を使い回す（getNativeModule は見つけたものを覚えるため）
    const manager = {
        setValues: (v: Record<string, string>) => written.push(JSON.parse(v["nexcord.command"])),
        getConstants: () => {
            reads++;
            return { settings: { ...defaults } };
        }
    };
    g.__turboModuleProxy = (name: string) => name === "SettingsManager" ? manager : null;
    g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.18", commands: ["pickImage", "powerState"], features: ["results", "trace"] };
    resetCommandsForTesting();
});

afterEach(() => {
    resetCommandsForTesting();
    delete g.__turboModuleProxy;
    delete g.__NEXCORD_NATIVE__;
});

const store = (id: string, result: unknown) => {
    defaults["nexcord.results"] = JSON.stringify([{ id: "古いもの", at: 1, result: { ok: true } }, { id, at: Date.now(), result }]);
};

test("返事が直接届かなくても、予備の道に残った結果で受け取る", async () => {
    assert.equal(tweakHas("results"), true);
    const waiting = requestTweak("pickImage", { purpose: "background" });
    assert.equal(written.length, 1);
    store(written[0].id, { ok: true, name: "b.jpg" });
    const started = Date.now();
    assert.deepEqual(await waiting, { ok: true, name: "b.jpg" });
    assert.ok(Date.now() - started >= 1000, "まず直接の返事を少し待ってから読みに行く");
    assert.equal(nativeState.viaStore, 1);
    assert.equal(nativeState.viaBridge, 0);
    assert.match(nativeState.last, /^pickImage：成功・予備の道/);
    assert.equal(nativeState.store, "読める");
});

test("直接届いたものは、あとで予備の道に見つかっても二重に渡さない", async () => {
    const waiting = requestTweak("pickImage", { purpose: "background" });
    const id = written[0].id;
    assert.equal(handleNativeResult(id, { ok: true, name: "c.jpg" }), true);
    assert.deepEqual(await waiting, { ok: true, name: "c.jpg" });
    store(id, { ok: true, name: "c.jpg" });
    assert.equal(handleNativeResult(id, { ok: true }), false);
    assert.equal(nativeState.viaBridge, 1);
    assert.equal(nativeState.viaStore, 0);
    // 待っているものがなければ、読みに行かない
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(reads, 0);
});

test("「やめる」で、その操作の返事を待つのをやめる", async () => {
    const pick = requestTweak("pickImage", { purpose: "background" });
    const power = requestTweak("powerState", {}, 5000);
    assert.equal(cancelTweakRequests("pickImage"), 1);
    assert.deepEqual(await pick, { ok: false, cancelled: true });
    assert.equal(nativeState.cancelled, 1);
    // 続けて頼むと、間をあけて書く
    await new Promise(r => setTimeout(r, 350));
    assert.equal(handleNativeResult(written[1].id, { ok: true, lowPower: false }), true);
    assert.deepEqual(await power, { ok: true, lowPower: false });
});

test("予備の道がない古い tweak では、読みに行かない", async () => {
    g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.17", commands: ["pickImage"] };
    const waiting = requestTweak("pickImage", { purpose: "background" }, 1600);
    store(written[0].id, { ok: true, name: "d.jpg" });
    assert.deepEqual(await waiting, { ok: false, error: "timeout" });
    assert.equal(reads, 0);
    assert.equal(nativeState.timeouts, 1);
    assert.deepEqual(tweakTrace(), []);
});

test("tweak の進み具合は、新しいものから時刻つきで出す", () => {
    const at = new Date(2026, 11, 18, 9, 5, 7).getTime();
    defaults["nexcord.trace"] = JSON.stringify([
        { at, text: "頼まれました：pickImage" },
        { at: at + 1000, text: "写真の選択が閉じました：1 枚" },
        { text: "時刻なし" }
    ]);
    assert.deepEqual(tweakTrace(2), ["--:--:-- 時刻なし", "09:05:08 写真の選択が閉じました：1 枚"]);
    defaults["nexcord.trace"] = "壊れた JSON";
    assert.deepEqual(tweakTrace(), []);
});

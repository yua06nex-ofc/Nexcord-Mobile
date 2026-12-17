/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// tweak への頼みごと（再読み込みなど）が SettingsManager に正しく書かれるか

import assert from "node:assert/strict";
import { test } from "node:test";

import { sendTweakCommand, tweakSupports } from "../src/js/native/commands";

test("tweak が受け付けるときだけ、nexcord.command に頼みごとを書く", async () => {
    const g = globalThis as Record<string, unknown>;
    const written: Record<string, unknown>[] = [];
    g.__turboModuleProxy = (name: string) => name === "SettingsManager" ? { setValues: (v: Record<string, unknown>) => written.push(v) } : null;

    g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.13" };
    assert.equal(tweakSupports("reload"), false);
    assert.equal(sendTweakCommand("reload"), false);
    assert.equal(written.length, 0);

    g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.14", commands: ["reload", "menu"] };
    assert.equal(sendTweakCommand("reload"), true);
    assert.equal(sendTweakCommand("reload"), true);
    assert.equal(written.length, 1, "続けて頼むと、前の頼みごとが上書きされないよう、次は少し待ってから書く");
    await new Promise(resolve => setTimeout(resolve, 350));
    assert.equal(written.length, 2);
    const commands = written.map(v => JSON.parse(String(v["nexcord.command"])));
    assert.deepEqual(commands.map(c => c.action), ["reload", "reload"]);
    assert.notEqual(commands[0].id, commands[1].id, "同じ頼みごとを続けても別のものと分かる");

    delete g.__turboModuleProxy;
    delete g.__NEXCORD_NATIVE__;
});

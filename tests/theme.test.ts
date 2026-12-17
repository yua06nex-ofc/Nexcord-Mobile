/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の色の部品に似せた偽のモジュールで、Nexcord テーマが色を置き換えるかを確かめる。
// 先に `npm run build` が必要。

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const DIST = new URL("../dist/nexcord.js", import.meta.url);

const FAKE_DISCORD = `
(function (global) {
    var modules = new Map();
    global.__d = function (factory, id, deps) { if (!modules.has(id)) modules.set(id, { factory: factory, deps: deps, isInitialized: false, publicModule: { exports: {} } }); };
    global.__r = function (id) {
        var m = modules.get(id);
        if (m.isInitialized) return m.publicModule.exports;
        m.isInitialized = true;
        m.factory(global, global.__r, null, null, m.publicModule, m.publicModule.exports, m.deps);
        return m.publicModule.exports;
    };
})(globalThis);
__d(function (g, r, i, a, module, exports) { exports.fileFinishedImporting = function () {}; }, 10, []);
__d(function (g, r, i, a, module, exports) {
    var SemanticColor = { BACKGROUND_BASE_LOW: { category: "bg" }, BRAND_500: { category: "brand" }, TEXT_NORMAL: { category: "text" }, SHEET_BACKGROUND_X: { color: "#232328" }, BUTTON_X: { color: "#5865f2" }, SUCCESS_X: { color: "#23a55a" } };
    exports.SemanticColor = SemanticColor;
    exports.RawColor = { BRAND_500: "#5865f2", BRAND_560: "#4752c4", RED_400: "#f23f43" };
    exports.default = { meta: { resolveSemanticColor: function (theme, token) { return (token && token.color) || "#111111"; } } };
    r(10).fileFinishedImporting("../discord_common/js/packages/tokens/native.tsx");
}, 20, [10]);
__r(20);
`;

function boot(theme?: Record<string, unknown>) {
    const ctx: Record<string, any> = { console: { info() { }, warn() { }, error() { }, log() { } } };
    if (theme) {
        ctx.__turboModuleProxy = (name: string) => name === "SettingsManager"
            ? { getConstants: () => ({ settings: { "nexcord.settings": JSON.stringify({ plugins: {}, theme }) } }), setValues: () => { } }
            : null;
    }
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(readFileSync(DIST, "utf8"), ctx);
    vm.runInContext(FAKE_DISCORD, ctx);
    return vm.runInContext("__r(20)", ctx);
}

const skip = !existsSync(DIST) && "dist/nexcord.js がありません";

test("Nexcord テーマは暗いテーマの背景とブランドの色だけを置き換える", { skip }, () => {
    const tokens = boot();
    const resolve = (theme: string, name: string) => tokens.default.meta.resolveSemanticColor(theme, tokens.SemanticColor[name]);
    assert.equal(resolve("dark", "BACKGROUND_BASE_LOW"), "#0f1530", "背景が Nexcord の色になる");
    assert.equal(resolve("dark", "BRAND_500"), "#6f86ff", "ブランドの色がアクセント色になる");
    assert.equal(resolve("dark", "TEXT_NORMAL"), "#111111", "対象外の色はそのまま");
    assert.equal(resolve("light", "BACKGROUND_BASE_LOW"), "#111111", "ライトテーマには手を出さない");
    assert.equal(tokens.RawColor.BRAND_500, "#6f86ff");
    assert.equal(tokens.RawColor.RED_400, "#f23f43");
});

test("対応表にない名前も、色の見た目で変える（灰色→色付け、青紫→アクセント）", { skip }, () => {
    const tokens = boot({ preset: "sakura" });
    const resolve = (name: string) => tokens.default.meta.resolveSemanticColor("darker", tokens.SemanticColor[name], {});
    assert.equal(resolve("SHEET_BACKGROUND_X"), "#301b25", "暗い灰色に Sakura の色味を付ける");
    assert.equal(resolve("BUTTON_X"), "#ff8db7", "Discord の青紫をアクセント色にする");
    assert.equal(resolve("SUCCESS_X"), "#23a55a", "ほかの色はそのまま");
    assert.equal(resolve("TEXT_NORMAL"), "#111111", "文字の色は変えない");
});

test("プリセットと自分で選んだ色が使われる", { skip }, () => {
    const sakura = boot({ preset: "sakura" });
    assert.equal(sakura.default.meta.resolveSemanticColor("dark", sakura.SemanticColor.BACKGROUND_BASE_LOW), "#2a1720");
    const custom = boot({ preset: "custom", customBase: "#202020", customAccent: "#ff0000" });
    assert.equal(custom.default.meta.resolveSemanticColor("midnight", custom.SemanticColor.BRAND_500), "#ff0000");
});

test("「Discord の色のまま」なら何も変えない", { skip }, () => {
    const tokens = boot({ preset: "discord" });
    assert.equal(tokens.default.meta.resolveSemanticColor("dark", tokens.SemanticColor.BACKGROUND_BASE_LOW), "#111111");
    assert.equal(tokens.RawColor.BRAND_500, "#5865f2");
});

test("色の名前が隠れた鍵（Symbol）にあっても見分ける（Discord 357 の形）", { skip }, () => {
    const tokens = boot();
    const key = Symbol("semanticColor");
    const token = (name: string) => ({ [key]: name });
    const resolve = tokens.default.meta.resolveSemanticColor;
    assert.equal(resolve("darker", token("BACKGROUND_BASE_LOWEST"), {}), "#0b0f23");
    assert.equal(resolve("darker", token("TEXT_NORMAL"), {}), "#111111");
});

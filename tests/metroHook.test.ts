/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 組み立てた dist/nexcord.js を、Metro の require とよく似た偽のバンドルの前に実行して、
// __d の横取りでモジュールの一覧が作れるかを確かめる。
// 先に `npm run build` が必要（npm test は build の後に動かす）。

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const DIST = new URL("../dist/nexcord.js", import.meta.url);

// Metro の require.js（本番ビルド）と同じ動きをする最小限のもの
const FAKE_METRO = `
var __METRO_GLOBAL_PREFIX__ = '';
(function (global) {
    var modules = new Map();
    function define(factory, moduleId, dependencyMap) {
        if (modules.has(moduleId)) return;
        modules.set(moduleId, { dependencyMap: dependencyMap, factory: factory, hasError: false, isInitialized: false, publicModule: { exports: {} } });
    }
    function metroRequire(moduleId) {
        var module = modules.get(moduleId);
        if (module && module.isInitialized) return module.publicModule.exports;
        module.isInitialized = true;
        var moduleObject = module.publicModule;
        moduleObject.id = moduleId;
        module.factory(global, metroRequire, null, null, moduleObject, moduleObject.exports, module.dependencyMap);
        module.factory = undefined;
        return moduleObject.exports;
    }
    global.__r = metroRequire;
    global[__METRO_GLOBAL_PREFIX__ + '__d'] = define;
    global.__c = function () { modules = new Map(); return modules; };
})(globalThis);
__d(function (g, r, i, a, module, exports) { exports.createElement = function () {}; exports.useState = function () {}; exports.useEffect = function () {}; exports.Fragment = Symbol.for("react.fragment"); exports.Component = function () {}; }, 0, [], "node_modules/react/index.js");
__d(function (g, r, i, a, module, exports) { function SettingsOverviewScreen() {} exports.default = SettingsOverviewScreen; exports.useSettingsSections = function () {}; }, 1, [], "modules/user_settings/overview/native/SettingsOverviewScreen.tsx");
__d(function (g, r, i, a, module) { module.exports = { sendMessage: function () {} }; }, 2, []);
__d(function (g, r, i, a, module) { var runnables = {}; g.__fakeRunnables = runnables; module.exports = { registerComponent: function (key, provider) { runnables[key] = provider; return key; }, runApplication: function () {} }; }, 3, []);
__d(function (g, r) { function DiscordRoot() {} r(0); r(3).registerComponent("Discord", function () { return DiscordRoot; }); }, 4, [0, 3]);
__r(0);
__r(4);
`;

test("nexcord.js が Discord より先に動くと、__d を横取りしてモジュールの一覧を作る", { skip: !existsSync(DIST) && "dist/nexcord.js がありません" }, () => {
    const logs: string[] = [];
    const ctx: Record<string, unknown> = {
        // V8 の vm には何も出さない console が最初からあるので、受け取れるものに差し替える
        console: { info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m), log: (m: string) => logs.push(m) },
        __NEXCORD_NATIVE__: { tweakVersion: "0.0.3", safeMode: false, safeReason: "", bundleSource: "bundled", directory: "/tmp", loadPath: "bridgeless", showDiagnostics: false }
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);

    vm.runInContext(readFileSync(DIST, "utf8"), ctx);
    vm.runInContext(FAKE_METRO, ctx);
    vm.runInContext("try{var f=globalThis.__NEXCORD_AFTER_MAIN__;if(typeof f===\"function\")f()}catch(e){}", ctx);

    const nexcord = ctx.nexcord as any;
    assert.equal(nexcord.metro.hookState(), "installed");
    const reg = nexcord.metro.getRegistry();
    assert.ok(reg, "一覧が見つからない");
    assert.equal(reg.size, 5);
    assert.ok(nexcord.metro.findByProps("createElement", "useState"));
    // まだ初期化されていないものは find では見つからない
    assert.equal(nexcord.metro.findByProps("sendMessage"), undefined);

    // 初期化を待つ
    let seen = undefined as any;
    nexcord.metro.waitFor(nexcord.metro.byProps("sendMessage"), (m: any) => { seen = m; });
    assert.equal(seen, undefined);
    vm.runInContext("__r(2)", ctx);
    assert.equal(typeof (seen as { sendMessage?: unknown; } | undefined)?.sendMessage, "function");

    // パスから探す（必要なら初期化する）
    const screen = nexcord.metro.findByFilePath("modules/user_settings/overview/native/SettingsOverviewScreen.tsx");
    assert.equal(screen.default.name, "SettingsOverviewScreen");
    assert.ok(logs.some(l => l.includes("Discord の準備ができました")), logs.join("\n"));

    // AppRegistry が初期化された時点で差し替わり、Discord のルートが Nexcord の画面ごと包まれる
    const root = (ctx.__fakeRunnables as Record<string, () => any>).Discord();
    assert.equal(root.displayName, "Nexcord(DiscordRoot)");
    assert.ok(logs.some(l => l.includes("AppRegistry に Nexcord の画面を組み込みました")), logs.join("\n"));
});

test("nexcord.js が Discord の後に動いても（古い tweak）壊れない", { skip: !existsSync(DIST) && "dist/nexcord.js がありません" }, () => {
    const ctx: Record<string, unknown> = { nativeLoggingHook: () => { } };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(FAKE_METRO, ctx);
    vm.runInContext(readFileSync(DIST, "utf8"), ctx);
    const nexcord = ctx.nexcord as any;
    assert.equal(nexcord.metro.hookState(), "late");
    assert.equal(nexcord.metro.getRegistry(), null);
    // 元の __d と __r はそのまま
    vm.runInContext("__d(function(g,r,i,a,m,e){e.x=1},9,[]); if (__r(9).x !== 1) throw new Error('壊れた')", ctx);
});

test("モジュールの初期化は 7 つの引数でそのまま呼び、入れ子の深さを数える", { skip: !existsSync(DIST) && "dist/nexcord.js がありません" }, () => {
    const ctx: Record<string, unknown> = {
        console: { info: () => { }, warn: () => { }, error: () => { }, log: () => { } },
        __NEXCORD_NATIVE__: { tweakVersion: "0.0.18", safeMode: false, safeReason: "", bundleSource: "bundled", directory: "/tmp", loadPath: "bridgeless", showDiagnostics: false }
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(readFileSync(DIST, "utf8"), ctx);
    vm.runInContext(FAKE_METRO, ctx);
    // 100 から 139 まで、それぞれが次のモジュールを最初に読み込む（40 段の入れ子）
    let chain = "";
    for (let i = 100; i < 140; i++) {
        const next = i < 139 ? `r(${i + 1});` : "";
        chain += `__d(function (g, r, i, a, module, exports) { "use strict"; ${next} exports.args = arguments.length; exports.self = !!this && "dependencyMap" in this; }, ${i}, [], "modules/chain/M${i}.tsx");\n`;
    }
    vm.runInContext(chain + "__r(100);", ctx);
    const exports = vm.runInContext("__r(120)", ctx) as { args: number; self: boolean; };
    assert.equal(exports.args, 7, "Metro と同じ 7 つの引数");
    // この偽の Metro は module.factory(...) の形で呼ぶので、その this をそのまま渡す（this がなければ直接呼ぶ）
    assert.equal(exports.self, true, "Metro が渡した this をそのまま渡す");
    const stats = (ctx.nexcord as any).metro.initDepthStats;
    assert.ok(stats.max >= 40, `深さ ${stats.max}`);
    assert.match(stats.chain, /M139\.tsx$/);
});

test("Metro が this なしで呼ぶときは、そのまま直接呼ぶ", { skip: !existsSync(DIST) && "dist/nexcord.js がありません" }, () => {
    const ctx: Record<string, unknown> = {
        console: { info: () => { }, warn: () => { }, error: () => { }, log: () => { } },
        __NEXCORD_NATIVE__: { tweakVersion: "0.0.18", safeMode: false, safeReason: "", bundleSource: "bundled", directory: "/tmp", loadPath: "bridgeless", showDiagnostics: false }
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(readFileSync(DIST, "utf8"), ctx);
    // 本物の Metro と同じく、factory を変数に取り出して this なしで呼ぶ
    vm.runInContext(FAKE_METRO.replace("module.factory(global,", "var factory = module.factory; factory(global,"), ctx);
    const exports = vm.runInContext(`__d(function (g, r, i, a, module, exports) { "use strict"; exports.args = arguments.length; exports.self = this === undefined; }, 7, []); __r(7)`, ctx) as { args: number; self: boolean; };
    assert.equal(exports.args, 7);
    assert.equal(exports.self, true);
});

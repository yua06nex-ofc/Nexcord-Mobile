/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の iOS 版と同じ形の偽のバンドルで、次を確かめる。
//   - __d の引数は 3 つ。ファイルのパスは各モジュールの最後の fileFinishedImporting で分かる
//   - SETTING_RENDERER_CONFIG に NEXCORD の項目が足される
//   - 設定の一覧（SettingsOverviewScreen）の sections に「Nexcord」の見出しが 1 回だけ足される
// 先に `npm run build` が必要。

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const DIST = new URL("../dist/nexcord.js", import.meta.url);

const FAKE_DISCORD = `
(function (global) {
    var modules = new Map();
    function define(factory, moduleId, dependencyMap) {
        if (modules.has(moduleId)) return;
        modules.set(moduleId, { dependencyMap: dependencyMap, factory: factory, hasError: false, isInitialized: false, publicModule: { exports: {} } });
    }
    function metroRequire(moduleId) {
        var module = modules.get(moduleId);
        if (module.isInitialized) return module.publicModule.exports;
        module.isInitialized = true;
        var moduleObject = module.publicModule;
        module.factory(global, metroRequire, null, null, moduleObject, moduleObject.exports, module.dependencyMap);
        return moduleObject.exports;
    }
    global.__r = metroRequire;
    global.__d = define;
})(globalThis);
// React（要素はただのオブジェクト）
__d(function (g, r, i, a, module, exports) {
    exports.createElement = function (type, props) { var p = Object.assign({}, props); var c = Array.prototype.slice.call(arguments, 2); if (c.length) p.children = c.length === 1 ? c[0] : c; return { type: type, props: p }; };
    exports.useState = function (v) { return [v, function () {}]; }; exports.useEffect = function () {}; exports.useReducer = function (f, v) { return [v, function () {}]; };
    exports.Fragment = Symbol.for("react.fragment"); exports.Component = function () {};
    r(10).fileFinishedImporting("node_modules/react/index.js");
}, 0, [10]);
// importTracker
__d(function (g, r, i, a, module, exports) { exports.fileFinishedImporting = function (path) { g.__imported = (g.__imported || 0) + 1; }; }, 10, []);
// 設定の定義（パスは Discord 357 と同じ）
__d(function (g, r, i, a, module, exports) {
    function AccountIcon() {}
    exports.SETTING_RENDERER_CONFIG = {
        ACCOUNT: { type: "route", useTitle: function () { return "Account"; }, parent: null, IconComponent: AccountIcon, usePredicate: function () { return true; }, screen: { route: "ACCOUNT", getComponent: function () { return function Account() {}; } } },
        THEME: { type: "toggle", title: function () { return "Theme"; }, useValue: function () { return true; } },
        APP_VERSION: { type: "static", useTitle: function () { return "App version"; } },
        LOGS: { type: "route", useTitle: function () { return "Logs"; } }
    };
    r(10).fileFinishedImporting("modules/user_settings/core/native/SettingsRendererConfig.tsx");
}, 11, [10]);
// 設定の一覧の画面（Discord 357 の形：SearchableSettingsList に木の節を渡し、見出しはフックが返す）
__d(function (g, r, i, a, module, exports) {
    var React = r(0);
    var sections = [{ useTitle: function () { return "アカウント設定"; }, settings: ["ACCOUNT"] }, { useTitle: function () { return "アプリ"; }, settings: ["THEME"] }, { label: "開発者設定", settings: ["APP_VERSION", "LOGS"] }];
    var overviewNode = { type: "list", useSections: function () { return sections; } };
    function SearchableSettingsList() {}
    function SettingsOverviewScreen() { return React.createElement(SearchableSettingsList, { node: overviewNode }); }
    exports.default = SettingsOverviewScreen;
    exports.__node = overviewNode;
    r(10).fileFinishedImporting("modules/user_settings/overview/native/SettingsOverviewScreen.tsx");
}, 12, [0, 10]);
// どんな名前にも値を返す Proxy（Discord の遅延読み込みの入れ物に似せたもの）。先に初期化される
__d(function (g, r, i, a, module) { module.exports = new Proxy({}, { get: function (t, k) { return typeof k === "string" ? "lazy:" + k : undefined; } }); }, 13, []);
__r(0);
__r(13);
__r(11);
`;

function boot(settings?: Record<string, unknown>) {
    const logs: string[] = [];
    const ctx: Record<string, any> = {
        console: { info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m), log: (m: string) => logs.push(m) }
    };
    if (settings) {
        ctx.__turboModuleProxy = (name: string) => name === "SettingsManager"
            ? { getConstants: () => ({ settings: { "nexcord.settings": JSON.stringify(settings) } }), setValues: () => { } }
            : null;
    }
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(readFileSync(DIST, "utf8"), ctx);
    vm.runInContext(FAKE_DISCORD, ctx);
    return { ctx, logs, nexcord: ctx.nexcord };
}

const skip = !existsSync(DIST) && "dist/nexcord.js がありません";

test("fileFinishedImporting からモジュールのパスが分かる", { skip }, () => {
    const { ctx, nexcord } = boot();
    assert.equal(ctx.__imported, 2, "元の fileFinishedImporting も呼ばれている");
    assert.ok(nexcord.metro.findByFilePath("modules/user_settings/core/native/SettingsRendererConfig.tsx")?.SETTING_RENDERER_CONFIG);
    // 何にでも値を返す Proxy は検索に当たらない
    assert.equal(typeof nexcord.metro.findByProps("SETTING_RENDERER_CONFIG").SETTING_RENDERER_CONFIG, "object");
    assert.equal(nexcord.metro.findByFilePath("node_modules/react/index.js")?.Fragment, Symbol.for("react.fragment"));
    assert.equal(nexcord.metro.pathStats.tracker, "横取り済み");
});

test("Discord の設定に Nexcord の項目と見出しが足される", { skip }, () => {
    const { ctx, nexcord } = boot();
    const config = nexcord.metro.findByProps("SETTING_RENDERER_CONFIG").SETTING_RENDERER_CONFIG;
    const entry = config.NEXCORD;
    assert.ok(entry, "項目が足されていない");
    assert.equal(entry.type, "route");
    assert.equal(entry.title(), "Nexcord");
    assert.equal(entry.screen.route, "NEXCORD");
    assert.equal(typeof entry.screen.getComponent(), "function");
    assert.equal(entry.usePredicate(), true, "見本にある usePredicate も用意する");

    assert.equal(entry.useTitle(), "Nexcord");
    assert.equal(entry.parent, null);

    // 一覧の画面を開く（描く）と、見出しのフックが包まれ、先頭に「Nexcord」が入る。何度描いても 1 回だけ
    const screen = vm.runInContext("__r(12)", ctx);
    screen.default();
    screen.default();
    const sections = screen.__node.useSections();
    screen.__node.useSections();
    assert.equal(sections[0].useTitle(), "Nexcord");
    // 「Nexcord」の見出しには、Nexcord の設定画面の「よく使うもの」と同じ並びで入る
    assert.deepEqual([...sections[0].settings], ["NEXCORD", "NEXCORD_THEME", "NEXCORD_STORE", "NEXCORD_MIREI"]);
    assert.equal(sections.filter((s: any) => s.settings.includes("NEXCORD")).length, 1);
    assert.equal(sections.length, 4);
    for (const [key, title] of [["NEXCORD_THEME", "カスタマイズ"], ["NEXCORD_STORE", "ストア"], ["NEXCORD_MIREI", "Mirei AI"]]) {
        assert.equal(config[key].type, "route");
        assert.equal(config[key].useTitle(), title);
        assert.equal(config[key].screen.route, key);
        assert.equal(typeof config[key].screen.getComponent(), "function");
        assert.equal(typeof config[key].IconComponent, "function");
    }
    assert.notEqual(config.NEXCORD_THEME.screen.getComponent(), entry.screen.getComponent(), "ページごとに別の画面");
    assert.equal(config.NEXCORD_THEME.screen.getComponent(), config.NEXCORD_THEME.screen.getComponent(), "同じページには同じ画面");

    // 「開発者設定」の見出しは、Nexcord の「困ったとき」の項目に置き換わる（名前も変わる）
    assert.equal(sections.filter((s: any) => s.label === "開発者設定").length, 0);
    const dev = sections.find((s: any) => s.label === "困ったとき（Nexcord）");
    assert.deepEqual([...dev.settings], ["NEXCORD_RESTART", "NEXCORD_DIAGNOSTICS", "NEXCORD_VERSION", "NEXCORD_TWEAK_VERSION"]);
    assert.equal(config.NEXCORD_RESTART.useTitle(), "Discord を再読み込み");
    assert.equal(config.NEXCORD_DIAGNOSTICS.useTitle(), "診断を表示");
    assert.equal(config.NEXCORD_VERSION.type, "static");
    assert.equal(config.NEXCORD_VERSION.useTitle(), "Nexcord");
    assert.match(config.NEXCORD_VERSION.useTrailing(), /^\d+\.\d+\.\d+$/);
    assert.equal(config.NEXCORD_RESTART.type, "pressable");
    // 何度描いても、置き換えた見出しはそのまま
    screen.default();
    assert.deepEqual([...screen.__node.useSections().find((s: any) => s.label === "困ったとき（Nexcord）").settings], [...dev.settings]);
});

test("設定でオフにすると、Discord の設定には何も足さない", { skip }, () => {
    const { ctx, nexcord } = boot({ plugins: {}, settingsEntry: false });
    assert.equal(nexcord.metro.findByProps("SETTING_RENDERER_CONFIG").SETTING_RENDERER_CONFIG.NEXCORD, undefined);
    const screen = vm.runInContext("__r(12)", ctx);
    screen.default();
    assert.equal(screen.__node.useSections().length, 3);
    assert.deepEqual([...screen.__node.useSections()[2].settings], ["APP_VERSION", "LOGS"], "開発者設定もそのまま");
});

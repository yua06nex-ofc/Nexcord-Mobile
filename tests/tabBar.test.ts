/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// タブバー（plugins/nexcordTabBar）・Discord の部品を包む仕組み（ui/wrapPart.ts）・本物のガラスの目印（ui/LiquidGlass.tsx）。

import assert from "node:assert/strict";
import { test } from "node:test";

import { activeTab, serverTarget, TABS, tabLabelSize, tabsWidth, visibleTabs } from "../src/js/plugins/nexcordTabBar/tabs";
import { gradientBands } from "../src/js/ui/customizeModel";
import { alphaBands, hasIcon, splitAlpha } from "../src/js/ui/icons";
import { glassNativeId, nativeGlassKind } from "../src/js/ui/LiquidGlass";
import { wrapExports, wrapPart } from "../src/js/ui/wrapPart";

test("タブは Nexcord-UI-Icons のアイコンを使い、整理パネル・Mirei はオンのときだけ出す", () => {
    for (const tab of TABS) assert.ok(hasIcon(tab.icon), tab.icon);
    assert.deepEqual(visibleTabs({ navigator: true, mirei: true }).map(t => t.id), ["servers", "dm", "organize", "mirei", "settings"]);
    assert.deepEqual(visibleTabs({ navigator: false, mirei: false }).map(t => t.id), ["servers", "dm", "settings"]);
    assert.ok(hasIcon("tabNotifications"));
});

test("選んでいるタブと、サーバーのタブで開くサーバー", () => {
    assert.equal(activeTab("123456789012345678"), "servers");
    assert.equal(activeTab(null), "dm");
    assert.equal(activeTab("@me"), "dm");
    assert.equal(serverTarget("1", "2", "3"), undefined, "サーバーを開いていれば、そのまま");
    assert.equal(serverTarget(null, "2", "3"), "2", "最後に開いていたサーバー");
    assert.equal(serverTarget(undefined, "@me", "3"), "3", "なければ一覧のいちばん上");
    assert.equal(serverTarget(null, null, null), undefined);
});

test("部品を包む：元の部品は必ず呼び、描いたものを差し替える", () => {
    let calls = 0;
    const Name = (props: { n: number; }) => { calls++; return { type: "Text", props: { children: props.n } }; };
    const exports: Record<string, any> = { default: Name, YouBarName: Name, useThing: () => 1 };
    const done = wrapExports(exports, /^YouBarName$|^useThing$/, (out: any) => ({ replaced: out.props.children }));
    assert.deepEqual(done, ["default（関数）"], "同じ部品は 1 回だけ包み、フックは包まない");
    assert.equal(exports.YouBarName, exports.default, "名前付きの書き出しにも、包んだものを入れる");
    assert.deepEqual(exports.default({ n: 3 }), { replaced: 3 });
    assert.deepEqual(exports.YouBarName({ n: 4 }), { replaced: 4 });
    assert.equal(calls, 2, "元の部品を呼んでいる");

    const memo = { $$typeof: Symbol.for("react.memo"), type: (p: { n: number; }) => ({ type: "View", props: { n: p.n } }) };
    const memoExports: Record<string, any> = { default: memo, YouBarName: memo };
    assert.deepEqual(wrapExports(memoExports, /^YouBarName$/, () => "差し替え"), ["default（memo・関数）"]);
    assert.equal(memo.type({ n: 1 }), "差し替え", "memo は中身を包む（2 回は包まない）");

    const frozen = Object.freeze({ default: () => null });
    assert.equal(wrapPart(frozen as any, "default", () => null), undefined, "書き換えられないものは、包めなかったことにする");

    const thrown = { default: () => ({ type: "View", props: {} }) };
    wrapPart(thrown, "default", () => { throw new Error("だめ"); });
    assert.deepEqual(thrown.default(), { type: "View", props: {} }, "差し替えで例外が出たら、元の描いたものを返す");
});

test("本物のガラスの目印（tweak 0.0.19 の Glass.m が読む形）", () => {
    assert.equal(glassNativeId("regular", 26), "nexcord.glass:regular:26");
    assert.equal(glassNativeId("clear", 16.25, { tint: "#F47FB238", interactive: true }), "nexcord.glass:clear:16.3:f47fb238:i");
    assert.equal(glassNativeId("clear", -3, { tint: "#fff" }), "nexcord.glass:clear:0", "おかしな色は付けない");

    const g = globalThis as { __NEXCORD_NATIVE__?: unknown; };
    const saved = g.__NEXCORD_NATIVE__;
    try {
        g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.18", features: ["results", "trace"] };
        assert.equal(nativeGlassKind(), undefined, "tweak が古ければ Liquid Glass 風");
        g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.19", features: ["results", "trace", "liquidGlass"], glass: "liquid" };
        assert.equal(nativeGlassKind(), "liquid");
        g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.19", features: ["liquidGlass"], glass: "blur" };
        assert.equal(nativeGlassKind(), "blur");
        g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.19", features: ["liquidGlass"], glass: "none" };
        assert.equal(nativeGlassKind(), undefined, "tweak が敷けなければ Liquid Glass 風");
    } finally {
        g.__NEXCORD_NATIVE__ = saved;
    }
});

test("タブの並びの幅は画面の幅から決める（名前の欄には幅がないため）", () => {
    assert.equal(tabsWidth(430), 265);
    assert.equal(tabsWidth(375), 210);
    assert.equal(tabsWidth(320), 170, "狭くても 170 は取る");
    assert.equal(tabsWidth(1024), 380, "iPad でも広げすぎない");
    assert.equal(tabsWidth(Number.NaN), 225);
    assert.equal(tabLabelSize(42), 9);
    assert.equal(tabLabelSize(46), 9.5);
    assert.equal(tabLabelSize(60), 10);
});

test("グラデーションの透明度は、色と分けて渡す（rgba のつやが白い不透明になった件）", () => {
    assert.deepEqual(splitAlpha("rgba(255, 255, 255, 0.2)"), ["#ffffff", 0.2]);
    assert.deepEqual(splitAlpha("#abc"), ["#aabbcc", 1]);
    assert.deepEqual(splitAlpha("#F47FB280"), ["#f47fb2", 128 / 255]);
    assert.equal(splitAlpha("red"), undefined);
    const bands = alphaBands(["rgba(255,0,0,1)", "rgba(0,0,255,0)"], 0, 3);
    const solid = gradientBands(["#ff0000", "#0000ff"], 0, 3);
    assert.equal(bands.direction, solid.direction);
    assert.deepEqual(bands.bands, ["rgba(0, 0, 255, 0)", "rgba(128, 0, 128, 0.5)", "rgba(255, 0, 0, 1)"], "元の帯と同じ向きで、透明度もつなぐ");
});

test("Mirei のバーは、入力欄の下の余白の中へ下げる（ホームバーの分は残す）", async () => {
    const { bannerDrop, BOTTOM_KEEP } = await import("../src/js/plugins/mireiAI/chatInput");
    assert.equal(bannerDrop(34), 34 - BOTTOM_KEEP);
    assert.equal(bannerDrop(6), 0, "余白が少なければ下げない（キーボードを開いているとき）");
    assert.equal(bannerDrop(undefined), 0);
    assert.equal(bannerDrop("34"), 0, "数でなければ下げない");
});

test("入力中の表示：箱なら下にすき間と丸い角を足し、箱でなければそのまま", async () => {
    const { spaceTyping, TYPING_GAP } = await import("../src/js/ui/chatLayout");
    const { setUIForTesting } = await import("../src/js/ui/react");
    const cloneElement = (el: any, props: any) => ({ ...el, props: { ...el.props, ...(props ?? {}) } });
    setUIForTesting({ cloneElement } as any, {} as any);
    try {
        const box = { type: "RCTView", props: { style: { position: "absolute" } } };
        const out = spaceTyping(box) as any;
        assert.deepEqual(out.props.style, [{ position: "absolute" }, { transform: [{ translateY: -TYPING_GAP }], borderRadius: 14 }]);
        function Part() { return null; }
        const part = { type: Part, props: {} };
        assert.equal(spaceTyping(part), part);
        assert.equal(spaceTyping(null), null);
    } finally {
        setUIForTesting(undefined, undefined);
    }
});

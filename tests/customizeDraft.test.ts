/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// カスタマイズの下書き（選ぶ → プレビュー → 保存・もどす）と、アプリのアイコンの読み方と、Mirei のバーの置き場所

import assert from "node:assert/strict";
import { test } from "node:test";

import { getSettings, resetSettingsForTesting } from "../src/js/api/settings";
import { iconIdFromNative } from "../src/js/native/appIcon";
import { withBanner } from "../src/js/plugins/mireiAI/chatInput";
import { themeSettings } from "../src/js/theme";
import { changedKeys, discardDraft, draftMode, draftStatus, draftTheme, hasDraft, pickDraft, pickIcon, pickMode, resetDraftForTesting, saveDraft } from "../src/js/ui/customizeDraft";
import { setUIForTesting } from "../src/js/ui/react";

const g = globalThis as Record<string, unknown>;

function fresh() {
    resetSettingsForTesting();
    resetDraftForTesting();
}

/** tweak への頼みごとを受け止める */
function captureCommands() {
    const written: Record<string, unknown>[] = [];
    g.__turboModuleProxy = (name: string) => name === "SettingsManager" ? { setValues: (v: Record<string, unknown>) => written.push(v) } : null;
    g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.17", commands: ["reload", "deleteBackground", "setAppIcon", "pickImage"] };
    return {
        actions: () => written.map(v => JSON.parse(String(v["nexcord.command"]))),
        done() { delete g.__turboModuleProxy; delete g.__NEXCORD_NATIVE__; }
    };
}

test("下書き：もどすと、下書きのあいだに足した端末の写真を消す（保存した写真は消さない）", async () => {
    // ネイティブの部品は一度探すと覚えるので、設定より先ににせの tweak を置く（このファイルの最初の試験にしてある）
    const tweak = captureCommands();
    fresh();
    try {
        pickDraft({ images: ["nexcord-local:keep.jpg"], activeImage: "nexcord-local:keep.jpg" });
        await saveDraft();
        await new Promise(resolve => setTimeout(resolve, 350));
        const before = tweak.actions().length;

        pickDraft({ images: ["nexcord-local:keep.jpg", "nexcord-local:new1.jpg", "https://example.com/a.jpg"], activeImage: "nexcord-local:new1.jpg" });
        discardDraft();
        await new Promise(resolve => setTimeout(resolve, 350));
        const deleted = tweak.actions().slice(before).filter(c => c.action === "deleteBackground").map(c => c.payload?.name ?? c.name);
        assert.deepEqual(deleted, ["new1.jpg"]);
        assert.equal(draftTheme().activeImage, "nexcord-local:keep.jpg");
        assert.equal(draftStatus(), "保存した設定に戻しました");
    } finally {
        tweak.done();
    }
});

test("下書き：選んだものはプレビューだけを変え、保存した値と同じなら下書きから外す", () => {
    fresh();
    const saved = themeSettings().preset;
    assert.equal(hasDraft(), false);
    pickDraft({ preset: "ocean" });
    assert.equal(draftTheme().preset, "ocean");
    assert.equal(themeSettings().preset, saved, "設定はまだ変わらない");
    assert.equal(hasDraft(), true);
    assert.deepEqual(changedKeys(), ["preset"]);
    assert.equal(draftStatus(), "未保存の変更があります");
    pickDraft({ preset: saved });
    assert.equal(hasDraft(), false, "元に戻したら未保存ではない");
});

test("下書き：保存で設定に書き、再読み込みが要ると返す", async () => {
    fresh();
    pickDraft({ preset: "forest", gradient: true, gradientPreset: "mint" });
    const result = await saveDraft();
    assert.equal(result.reload, true);
    assert.equal(themeSettings().preset, "forest");
    assert.equal(themeSettings().gradientPreset, "mint");
    assert.equal((getSettings().theme as Record<string, unknown>).gradient, true);
    assert.equal(hasDraft(), false);
    assert.match(draftStatus(), /保存しました/);
});

test("下書き：写真の種類を選んで写真がまだないときは、写真を選ぶよう伝える", () => {
    fresh();
    pickMode("photo");
    assert.equal(draftMode(), "photo", "写真がなくても写真の種類のまま");
    assert.equal(draftStatus(), "写真を選んでください");
    pickMode("gradient");
    assert.equal(draftMode(), "gradient");
    assert.equal(draftTheme().gradient, true);
});

test("下書き：アイコンはいまのアイコンと違うときだけ下書きになる", () => {
    fresh();
    pickIcon("Sakura");
    assert.equal(hasDraft(), true);
    pickIcon("Original");
    assert.equal(hasDraft(), false);
});

test("tweak が教えるアイコンの名前を、Nexcord のアイコンの名前にする", () => {
    assert.equal(iconIdFromNative("primary"), "Original");
    assert.equal(iconIdFromNative("NexcordAlt-Sakura"), "Sakura");
    assert.equal(iconIdFromNative("DiscordIcon-Something"), "", "Discord のアイコンなら、どれも選んでいない");
});

test("Mirei のバーは、入力欄のいちばん外が箱（View）のときだけ、その最後に入れる", () => {
    const View = { displayName: "View" };
    const fakeReact = {
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props: { ...(props as object), children } }),
        cloneElement: (el: any, props: unknown, ...children: unknown[]) => ({ type: el.type, props: { ...el.props, ...(props as object), children } }),
        useState: () => [0, () => { }], useEffect: () => { }, useReducer: () => [0, () => { }], useRef: (v: unknown) => ({ current: v }), Fragment: Symbol.for("react.fragment")
    };
    setUIForTesting(fakeReact as any, { View } as any);
    try {
        const input = { type: View, props: { style: { padding: 8 }, children: ["文字の欄"] } };
        const placed = withBanner(input) as any;
        assert.ok(placed, "View なら入れる");
        assert.equal(placed.type, View);
        assert.deepEqual(placed.props.style, { padding: 8 }, "元の形は変えない");
        assert.deepEqual(placed.props.children[0], ["文字の欄"], "元の中身は 1 つ目にそのまま");
        assert.equal(placed.props.children.length, 2, "最後にバーの枠");
        assert.notEqual(withBanner({ type: "RCTView", props: {} }), undefined, "ネイティブのふつうの箱にも入れる");
        assert.equal(withBanner({ type: "RCTSinglelineTextInputView", props: {} }), undefined, "文字の欄の中には入れない");
        assert.equal(withBanner({ type: () => null, props: {} }), undefined, "部品のときは入れない（上に浮かべる）");
        assert.equal(withBanner(null), undefined);
        assert.equal(withBanner({ type: Symbol.for("react.fragment"), props: {} }), undefined, "Fragment には入れない");
    } finally {
        setUIForTesting(undefined, undefined);
    }
});

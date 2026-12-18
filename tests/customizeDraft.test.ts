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
import { chatInputState, withBanner } from "../src/js/plugins/mireiAI/chatInput";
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
    pickMode("mix");
    assert.equal(draftMode(), "mix");
    assert.equal(draftStatus(), "写真を選んでください", "写真＋グラデーションでも写真が要る");
    assert.equal(draftTheme().gradientOverlay, 45);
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

test("Mirei のバーは、入力欄の中の最初の箱（View）の最後に入れる", () => {
    const View = { displayName: "View" };
    const MEMO = Symbol.for("react.memo");
    const fakeReact = {
        createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props: children.length ? { ...(props as object), children } : { ...(props as object) } }),
        cloneElement: (el: any, props: unknown, ...children: unknown[]) => ({ type: el.type, props: { ...el.props, ...(props as object), children } }),
        memo: (type: unknown, compare?: unknown) => ({ $$typeof: MEMO, type, compare }),
        useState: () => [0, () => { }], useEffect: () => { }, useReducer: () => [0, () => { }], useRef: (v: unknown) => ({ current: v }), Fragment: Symbol.for("react.fragment")
    };
    setUIForTesting(fakeReact as any, { View } as any);
    const box = (children: unknown) => ({ type: View, props: { style: { padding: 8 }, children } });
    const slotOf = (el: any) => el.props.children[1];
    try {
        const placed = withBanner(box(["文字の欄"])) as any;
        assert.ok(placed, "View なら入れる");
        assert.equal(placed.type, View);
        assert.deepEqual(placed.props.style, { padding: 8 }, "元の形は変えない");
        assert.deepEqual(placed.props.children[0], ["文字の欄"], "元の中身は 1 つ目にそのまま");
        assert.equal(placed.props.children.length, 3, "元の中身のあとに、バーの枠とすりガラスの枠");
        assert.equal(slotOf(placed).key ?? slotOf(placed).props.key, "nexcord-mirei-bar");
        const glass = placed.props.children[2];
        assert.equal(glass.key ?? glass.props.key, "nexcord-glass", "すりガラスは最後（zIndex -1 で後ろに回る）");
        assert.notEqual(withBanner({ type: "RCTView", props: {} }), undefined, "ネイティブのふつうの箱にも入れる");
        assert.equal(withBanner({ type: "RCTSinglelineTextInputView", props: {} }), undefined, "文字の欄の中には入れない");
        assert.equal(withBanner(null), undefined);
        assert.equal(withBanner({ type: Symbol.for("react.fragment"), props: {} }), undefined, "子のない Fragment には入れない");

        // いちばん外が Discord の部品なら、それを代わりに描く部品で包み、描いたものの中の箱に入れる（v0.0.34 の実機）
        chatInputState.placement = "";
        function ChatInputInner(props: { label: string; }) { return box([props.label]); }
        const wrapped = withBanner({ type: ChatInputInner, props: { label: "文字の欄" } }) as any;
        assert.equal(typeof wrapped.type, "function");
        assert.equal(wrapped.type.displayName, "Nexcord(ChatInputInner)");
        assert.deepEqual(wrapped.props, { label: "文字の欄" }, "props はそのまま渡す");
        const drawn = wrapped.type(wrapped.props);
        assert.equal(drawn.type, View);
        assert.deepEqual(drawn.props.children[0], ["文字の欄"]);
        assert.equal(chatInputState.placement, "inside");
        assert.equal(chatInputState.path, "ChatInputInner › View");
        assert.equal(withBanner({ type: ChatInputInner, props: {} }).type, wrapped.type, "同じ部品には、いつも同じ包みを使う（作り直さない）");

        // forwardRef は ref を分けて渡す
        let gotRef: unknown;
        const Forward = { $$typeof: Symbol.for("react.forward_ref"), render: (props: any, ref: unknown) => { gotRef = ref; return box([props.label]); }, displayName: "Forward" };
        const viaRef = withBanner({ type: Forward, props: { label: "a", ref: "ref" } }) as any;
        const drawnRef = viaRef.type(viaRef.props);
        assert.equal(gotRef, "ref");
        assert.equal(drawnRef.props.children.length, 3);

        // memo は中身を包み、比べ方は残す
        const compare = () => true;
        const Memo = { $$typeof: MEMO, type: function MemoInner() { return box([]); }, compare };
        const viaMemo = withBanner({ type: Memo, props: {} }) as any;
        assert.equal(viaMemo.type.$$typeof, MEMO);
        assert.equal(viaMemo.type.compare, compare);
        assert.equal(viaMemo.type.type({}).props.children.length, 3);

        // Fragment・Provider は、子が 1 つならその中から探す
        const inFragment = withBanner({ type: Symbol.for("react.fragment"), props: { children: box(["x"]) } }) as any;
        assert.equal(inFragment.props.children[0].props.children.length, 3);

        // 箱が見つからなければ、元のまま描いて「浮かべる」にする
        chatInputState.placement = "";
        function OnlyText() { return { type: "RCTSinglelineTextInputView", props: {} }; }
        const notPlaced = withBanner({ type: OnlyText, props: {} }) as any;
        assert.deepEqual(notPlaced.type({}), { type: "RCTSinglelineTextInputView", props: {} });
        assert.equal(chatInputState.placement, "outside");

        // たどるのは 3 段まで
        chatInputState.placement = "";
        function Level3() { return box([]); }
        function Level2() { return { type: Level3, props: {} }; }
        function Level1() { return { type: Level2, props: {} }; }
        function Level0() { return { type: Level1, props: {} }; }
        let el: any = withBanner({ type: Level0, props: {} });
        for (let i = 0; i < 3 && typeof el?.type === "function"; i++) el = el.type(el.props);
        assert.equal(el.type, Level3, "4 段目は包まない");
        assert.equal(chatInputState.placement, "outside");
    } finally {
        setUIForTesting(undefined, undefined);
    }
});

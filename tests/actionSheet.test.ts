/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
    actionSheetState, addMessageAction, findInTree, insertNexcordRows, isMessageSheetKey, isRowGroup,
    NEXCORD_GROUP_KEY, renderTargetOf, resetActionSheetForTesting, setPressDelayForTesting
} from "../src/js/api/actionSheet";
import { setRegistryForTesting } from "../src/js/metro";
import { setUIForTesting } from "../src/js/ui/react";

const fakeReact: any = {
    createElement: (type: unknown, props: any, ...children: unknown[]) => {
        const { key, ...rest } = props ?? {};
        return { type, key: key ?? null, props: children.length ? { ...rest, children: children.length === 1 ? children[0] : children } : rest };
    },
    useState: (v: unknown) => [v, () => { }],
    useEffect: () => { },
    useReducer: () => [0, () => { }],
    useRef: (v: unknown) => ({ current: v }),
    Fragment: Symbol.for("react.fragment")
};
const el = fakeReact.createElement;

function ActionSheetRow() { return null; }
function ActionSheetRowGroup() { return null; }
function ActionSheetIcon() { return null; }
Object.assign(ActionSheetRow, { Group: ActionSheetRowGroup, Icon: ActionSheetIcon });

function discordRows() {
    return el(ActionSheetRowGroup, { hasIcons: true },
        el(ActionSheetRow, { label: "返信", onPress() { } }),
        el(ActionSheetRow, { label: "コピー", onPress() { } }));
}

function setup(sheetExports: any) {
    const hidden: unknown[] = [];
    const sheets = { openLazy(_lazy: unknown, _key: unknown, _props: unknown) { }, hideActionSheet(key: unknown) { hidden.push(key); } };
    setRegistryForTesting(new Map<unknown, any>([
        [1, { isInitialized: true, publicModule: { exports: sheets } }],
        [2, { isInitialized: true, publicModule: { exports: { ActionSheetRow, ActionSheet() { } } } }],
        [3, { isInitialized: true, publicModule: { exports: { getAssetByID: (id: number) => id === 1 ? { name: "LanguageIcon" } : id === 2 ? { name: "CopyIcon" } : undefined, registerAsset() { } } } }]
    ]));
    setUIForTesting(fakeReact, {} as any);
    setPressDelayForTesting(0);
    return { sheets, hidden, sheetExports };
}

const tick = () => new Promise(resolve => setImmediate(resolve));

test("actionSheet: シートのキーを見分ける", () => {
    assert.equal(isMessageSheetKey("MessageLongPressActionSheet"), true);
    assert.equal(isMessageSheetKey("x-MessageLongPressActionSheet"), true);
    assert.equal(isMessageSheetKey("UserProfileActionSheet"), false);
    assert.equal(isMessageSheetKey(undefined), false);
});

test("actionSheet: memo と forwardRef の中の描画の関数を見つける", () => {
    function Sheet() { return null; }
    const memo = { $$typeof: Symbol.for("react.memo"), type: { $$typeof: Symbol.for("react.forward_ref"), render: Sheet } };
    const target = renderTargetOf({ default: memo });
    assert.equal(target?.holder, memo.type);
    assert.equal(target?.key, "render");
    assert.equal(renderTargetOf({ default: 1 }), null);
});

test("actionSheet: 行のまとまりを名前と形で見分け、後ろに Nexcord のまとまりを置く", () => {
    setUIForTesting(fakeReact, {} as any);
    const anonymous = el(function () { return null; }, { hasIcons: false }, el(ActionSheetRow, { label: "a", onPress() { } }), null);
    assert.equal(isRowGroup(anonymous), true);
    assert.equal(isRowGroup(el("View", { hasIcons: true }, el("Text", {}))), false);

    const tree = el("View", {}, discordRows(), el(ActionSheetRowGroup, { hasIcons: true }, el(ActionSheetRow, { label: "削除", onPress() { } })));
    const row = el(ActionSheetRow, { key: "nexcord-x", label: "テスト", onPress() { } });
    assert.equal(insertNexcordRows(tree, [row], ActionSheetRowGroup), true);
    const children = tree.props.children;
    assert.equal(children[1].key, NEXCORD_GROUP_KEY);
    assert.equal(children[1].props.children, row);
    // 2 回目は足さない
    assert.equal(insertNexcordRows(tree, [row], ActionSheetRowGroup), true);
    assert.equal(tree.props.children.length, 3);

    // まとまりの部品がなければ、最初のまとまりの最後に足す
    const plain = el("View", {}, discordRows());
    assert.equal(insertNexcordRows(plain, [row]), true);
    assert.equal(findInTree(plain, e => e.key === "nexcord-x")?.props.label, "テスト");
    // 行のまとまりがなければ何もしない
    assert.equal(insertNexcordRows(el("View", {}, el("Text", {})), [row], ActionSheetRowGroup), false);
});

test("actionSheet: openLazy で開いたメッセージのシートに行を足し、押すとメニューを閉じてから呼ぶ", async () => {
    resetActionSheetForTesting();
    function MessageSheet(props: any) { return el("View", { message: props.message }, discordRows()); }
    const sheetExports = { default: MessageSheet };
    const { sheets, hidden } = setup(sheetExports);
    const pressed: any[] = [];
    const message = { id: "1", channel_id: "2", content: "hello" };

    const off = addMessageAction({ id: "x", label: m => `テスト ${m.content}`, icon: ["NoSuchIcon", "LanguageIcon"], onPress: (m, c) => pressed.push([m, c]) });
    const hidden2 = addMessageAction({ id: "y", label: "出ない", filter: () => false, onPress() { } });
    assert.equal(actionSheetState.openLazy, true);

    sheets.openLazy(Promise.resolve(sheetExports), "MessageLongPressActionSheet", { message });
    await tick();
    assert.equal(actionSheetState.found, true);
    assert.match(actionSheetState.method, /openLazy/);
    assert.equal(actionSheetState.recentKeys[0], "MessageLongPressActionSheet");

    const tree = sheetExports.default({ message });
    const group = findInTree(tree, e => e.key === NEXCORD_GROUP_KEY);
    assert.ok(group);
    const row = group.props.children;
    assert.equal(row.props.label, "テスト hello");
    assert.equal(row.props.icon.type, ActionSheetIcon);
    assert.equal(row.props.icon.props.source, 1);
    assert.equal(findInTree(tree, e => e.props?.label === "出ない"), undefined);

    row.props.onPress();
    assert.deepEqual(hidden, ["MessageLongPressActionSheet"]);
    assert.equal(pressed.length, 1);
    assert.equal(pressed[0][0], message);

    hidden2();
    off();
    assert.equal(sheetExports.default, MessageSheet);
    assert.equal(actionSheetState.status, "使っていない");
    resetActionSheetForTesting();
    setRegistryForTesting(null);
});

test("actionSheet: 行のまとまりが奥の部品にあれば、その部品の描画を追う", async () => {
    resetActionSheetForTesting();
    function Inner() { return el("View", {}, discordRows()); }
    function MessageSheet() { return el(Inner, {}); }
    const sheetExports = { default: MessageSheet };
    const { sheets } = setup(sheetExports);
    const off = addMessageAction({ id: "x", label: "テスト", onPress() { } });
    sheets.openLazy(Promise.resolve(sheetExports), "MessageLongPressActionSheet", { message: { id: "1" } });
    await tick();

    const outer = (sheetExports.default as any)({ message: { id: "1" } });
    assert.notEqual(outer.type, Inner);
    const again = (sheetExports.default as any)({ message: { id: "1" } });
    assert.equal(again.type, outer.type, "包んだ部品は毎回同じもの");
    const inner = outer.type({});
    assert.ok(findInTree(inner, e => e.key === NEXCORD_GROUP_KEY));
    off();
    resetActionSheetForTesting();
    setRegistryForTesting(null);
});

test("actionSheet: Discord の部品が見つからなくても落ちない", async () => {
    resetActionSheetForTesting();
    setRegistryForTesting(new Map());
    const off = addMessageAction({ id: "x", label: "テスト", onPress() { } });
    assert.equal(actionSheetState.status, "Discord の部品を待っています");
    assert.equal(actionSheetState.found, false);
    off();
    assert.equal(actionSheetState.status, "使っていない");
    setRegistryForTesting(null);
});

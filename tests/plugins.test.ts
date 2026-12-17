/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 移植したプラグインの変換と、送信前の処理（MessageActions の包み）を確かめる

import assert from "node:assert/strict";
import { test } from "node:test";

import { addPreSendListener } from "../src/js/api/messageEvents";
import { definePluginSettings } from "../src/js/api/options";
import { resetSettingsForTesting } from "../src/js/api/settings";
import { buildRules, cleanUrl } from "../src/js/plugins/clearURLs";
import { sign } from "../src/js/plugins/signature";
import { isAllowed } from "../src/js/plugins/silentTyping";
import { reverseText } from "../src/js/plugins/talkInReverse";
import { unindentMessage } from "../src/js/plugins/unindent";
import { capitalize } from "../src/js/plugins/writeUpperCase";

test("Unindent はコードブロックの共通の字下げを詰める", () => {
    const msg = { content: "見て\n```js\n    if (a) {\n        b();\n    }\n```" };
    unindentMessage(msg);
    assert.equal(msg.content, "見て\n```js\nif (a) {\n    b();\n}\n```");
    const inline = { content: "```  x```" };
    unindentMessage(inline);
    assert.equal(inline.content, "```  x```");
});

test("WriteUpperCase は文の頭を大文字にし、除外の言葉は残す", () => {
    const msg = { content: "hello there. how are you? ok fine" };
    capitalize(msg, "http, https, ok");
    assert.equal(msg.content, "Hello there. How are you? ok fine");
});

test("TalkInReverse は絵文字を壊さずに逆にする", () => {
    assert.equal(reverseText("ab😀c"), "c😀ba");
});

test("Signature は記号つきの署名を足す", () => {
    assert.equal(sign("やあ", "Nexcord", ">"), "やあ\n> Nexcord");
    assert.equal(sign("やあ", "Nexcord", ""), "やあ\nNexcord");
});

test("ClearURLs は規則に合うパラメーターだけ取り除く", () => {
    const rules = buildRules({
        amazon: { urlPattern: "^https?:\\/\\/(?:[a-z0-9-]+\\.)*?amazon\\.", rules: ["tag", "ref_?"], rawRules: ["\\/ref=[^/?]*"] },
        globalRules: { urlPattern: ".*", rules: ["utm_[a-z]+"], exceptions: ["^https?:\\/\\/keep\\.example"] }
    });
    assert.equal(cleanUrl("https://www.amazon.co.jp/dp/B0/ref=sr_1?tag=x&th=1#top", rules), "https://www.amazon.co.jp/dp/B0?th=1#top");
    assert.equal(cleanUrl("https://example.com/a?utm_source=x&utm_medium=y", rules), "https://example.com/a");
    assert.equal(cleanUrl("https://keep.example/a?utm_source=x", rules), "https://keep.example/a?utm_source=x");
    assert.equal(cleanUrl("https://example.com/a", rules), "https://example.com/a");
});

test("SilentTyping は指定した場所だけ入力中を出す", () => {
    assert.equal(isAllowed("1", ""), false);
    assert.equal(isAllowed("1", "1, 2"), true);
    assert.equal(isAllowed("3", "9", () => "9"), true);
    assert.equal(isAllowed("3", "9", () => "8"), false);
});

test("プラグインの設定は初期値を返し、書くと保存される", () => {
    resetSettingsForTesting();
    const options = definePluginSettings({
        name: { type: "string", label: "名前", default: "a" },
        on: { type: "boolean", label: "オン", default: true },
        mode: { type: "select", label: "形", default: "x", options: [{ label: "X", value: "x" }, { label: "Y", value: "y" }] }
    });
    options.bind("Test");
    assert.equal(options.store.name, "a");
    options.store.name = "b";
    options.store.on = false;
    options.store.mode = "z";
    assert.equal(options.store.name, "b");
    assert.equal(options.store.on, false);
    assert.equal(options.store.mode, "x", "選べない値は初期値に戻す");
});

test("送信前の処理は sendMessage を包み、止めることもできる", async () => {
    const { installMessageEvents, messageEventsState } = await import("../src/js/api/messageEvents");
    const { setRegistryForTesting } = await import("../src/js/metro");
    const sent: unknown[] = [];
    const actions = {
        sendMessage(channelId: string, message: { content: string; }) { sent.push([channelId, message.content]); return Promise.resolve("ok"); },
        editMessage() { return Promise.resolve(); }
    };
    const modules = new Map([[1, { isInitialized: true, publicModule: { exports: actions } }]]);
    setRegistryForTesting(modules as never);
    installMessageEvents();
    assert.equal(messageEventsState.status, "組み込み済み");

    const offUpper = addPreSendListener((_, msg) => { msg.content = msg.content.toUpperCase(); });
    const offBlock = addPreSendListener((_, msg) => msg.content.includes("SECRET") ? { cancel: true } : undefined);
    await actions.sendMessage("c1", { content: "hi" });
    await actions.sendMessage("c1", { content: "secret" });
    offUpper();
    offBlock();
    await actions.sendMessage("c1", { content: "bye" });
    assert.deepEqual(sent, [["c1", "HI"], ["c1", "bye"]]);
    setRegistryForTesting(null);
});

// ---- 改良したところのテスト ----

import { cleanMessage } from "../src/js/plugins/clearURLs";
import { shouldSign } from "../src/js/plugins/signature";
import { effectiveList, implicitReason, isExplicitlyDisallowed, locationOf, shouldHideTyping, toggleLocation, toMillis, type TypingSettings } from "../src/js/plugins/silentTyping/logic";
import { graphemes } from "../src/js/plugins/talkInReverse";
import { parseBlockedWords } from "../src/js/plugins/writeUpperCase";
import { reapplyOnOpen } from "../src/js/plugins/noNitroUpsell";

test("ClearURLs はメッセージの中のリンクを掃除し、変わったかを返す", () => {
    const rules = buildRules({ g: { urlPattern: ".*", rules: ["utm_[a-z]+"] } } as never);
    const msg = { content: "見て https://example.com/a?utm_source=x&id=1 です" };
    assert.equal(cleanMessage(msg, rules), true);
    assert.equal(msg.content, "見て https://example.com/a?id=1 です");
    assert.equal(cleanMessage({ content: "リンクなし" }, rules), false);
    assert.equal(cleanUrl("https://example.com/?&", rules), "https://example.com/?&");
    assert.deepEqual(buildRules({ bad: { urlPattern: "(" }, none: {} } as never), []);
});

test("Signature は署名が空なら付けない", () => {
    assert.equal(shouldSign(true, "Nexcord"), true);
    assert.equal(shouldSign(true, "  "), false);
    assert.equal(shouldSign(false, "Nexcord"), false);
});

const typing = (patch: Partial<TypingSettings> = {}): TypingSettings => ({
    enabledGlobally: true, defaultHidden: true, enabledLocations: "", disabledLocations: "",
    alwaysEnableInActiveVoiceChat: false, temporaryEnableThresholdServers: 0, temporaryEnableThresholdDirectMessages: 0, ...patch
});

test("SilentTyping の判定は Windows 版と同じ", () => {
    assert.equal(isExplicitlyDisallowed(typing(), "c1", "g1"), true);
    assert.equal(isExplicitlyDisallowed(typing({ disabledLocations: "g1" }), "c1", "g1"), false);
    assert.equal(isExplicitlyDisallowed(typing({ defaultHidden: false }), "c1"), false);
    assert.equal(isExplicitlyDisallowed(typing({ defaultHidden: false, enabledLocations: "c1" }), "c1"), true);
    assert.equal(isExplicitlyDisallowed(typing({ enabledGlobally: false }), "c1"), false);
    assert.deepEqual(effectiveList(typing({ disabledLocations: " a, ,b " })), ["a", "b"]);
    assert.equal(locationOf(typing({ disabledLocations: "g1" }), "c1", "g1"), "guild");
});

test("SilentTyping はボイスチャンネルと送ったばかりのときは出す", () => {
    const ctx = { channelId: "c1", guildId: "g1", channelFound: true, now: 10_000 };
    assert.equal(implicitReason(typing({ alwaysEnableInActiveVoiceChat: true }), { ...ctx, voiceChannelId: "c1" }), 1);
    assert.equal(implicitReason(typing({ temporaryEnableThresholdServers: 5 }), { ...ctx, lastOwnMessageAt: 6_000 }), 2);
    assert.equal(implicitReason(typing({ temporaryEnableThresholdServers: 5 }), { ...ctx, lastOwnMessageAt: 4_000 }), 0);
    assert.equal(implicitReason(typing({ temporaryEnableThresholdServers: 5 }), { ...ctx, channelFound: false, lastOwnMessageAt: 9_000 }), 0);
    assert.equal(shouldHideTyping(typing({ temporaryEnableThresholdServers: 5 }), { ...ctx, lastOwnMessageAt: 9_000 }), false);
    assert.equal(shouldHideTyping(typing(), ctx), true);
});

test("SilentTyping の場所の切り替えと時刻の読み取り", () => {
    assert.deepEqual(toggleLocation(typing({ disabledLocations: "a" }), "b"), { key: "disabledLocations", value: "a, b" });
    assert.deepEqual(toggleLocation(typing({ disabledLocations: "a, b" }), "a"), { key: "disabledLocations", value: "b" });
    assert.deepEqual(toggleLocation(typing({ defaultHidden: false }), "c"), { key: "enabledLocations", value: "c" });
    assert.equal(toMillis(new Date(5)), 5);
    assert.equal(toMillis({ valueOf: () => 7 }), 7);
    assert.equal(toMillis("1970-01-01T00:00:00.010Z"), 10);
    assert.equal(toMillis("x"), undefined);
});

test("TalkInReverse は絵文字のまとまりとメンション・リンクを壊さない", () => {
    for (const useSegmenter of [true, false]) {
        assert.deepEqual(graphemes("a👍🏽👨‍👩‍👧🇯🇵が", useSegmenter), ["a", "👍🏽", "👨‍👩‍👧", "🇯🇵", "が"]);
    }
    assert.equal(reverseText("hi <@123> https://a.b/c ok"), "ko https://a.b/c <@123> ih");
    assert.equal(reverseText("<:nex:42>ab"), "ba<:nex:42>");
});

test("WriteUpperCase は空の言葉を無視し、カンマの前後の空白を問わない", () => {
    assert.deepEqual(parseBlockedWords("http,https ,  , OK"), ["http", "https", "ok"]);
    const msg = { content: "hello. ok then" };
    capitalize(msg, "");
    assert.equal(msg.content, "Hello. Ok then");
});

test("Unindent は変わったかを返す", () => {
    assert.equal(unindentMessage({ content: "コードなし" }), false);
    assert.equal(unindentMessage({ content: "```\n  a\n```" }), true);
});

test("NoNitroUpsell の接続し直したときの処理は Windows 版と同じ条件", () => {
    const state: Record<string, unknown> = { premiumTypeActual: 2, premiumTypeOverride: undefined };
    assert.equal(reapplyOnOpen(state), true);
    assert.equal(state.premiumTypeOverride, 2);
    assert.equal(reapplyOnOpen({ premiumTypeActual: 0 }), false);
    assert.equal(reapplyOnOpen(undefined), false);
});

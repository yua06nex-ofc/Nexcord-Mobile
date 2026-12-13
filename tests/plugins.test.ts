/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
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

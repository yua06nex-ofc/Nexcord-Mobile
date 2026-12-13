/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Mirei AI：AI サービスの順番、メッセージの書き出し、DM の扱い、頼み方（プロンプト）

import assert from "node:assert/strict";
import { test } from "node:test";

import { buildPrompt, formatMessage } from "../src/js/plugins/mireiAI/api";
import { parseOrder } from "../src/js/plugins/mireiAI/settings";

test("AI サービスの順番を読む（知らない名前と重なりは外す）", () => {
    assert.deepEqual(parseOrder("gemini, groq > nvidia"), ["gemini", "groq", "nvidia"]);
    assert.deepEqual(parseOrder("Groq, chatgpt, groq, openrouter"), ["groq", "openrouter"]);
    assert.deepEqual(parseOrder(""), []);
});

test("メッセージを 1 行に書き出す", () => {
    const line = formatMessage({ author: { globalName: "ゆず" }, content: "こんにちは", timestamp: new Date(2026, 11, 13, 9, 5), attachments: [{}], embeds: [] });
    assert.equal(line, "[09:05] ゆず: こんにちは [1 attachment(s)]");
    assert.equal(formatMessage({ author: { username: "a" }, content: "", timestamp: "x", attachments: [], embeds: [{}] }), "[--:--] a: [embed]");
});

test("翻訳・解説・質問はチャンネルなしで頼める。要約はチャンネルが要る", () => {
    assert.match(buildPrompt({ kind: "translate", text: "hello" }, undefined), /Translate the following text into Japanese[\s\S]*<text>\nhello\n<\/text>/);
    assert.match(buildPrompt({ kind: "explain", text: "lol" }, undefined), /Explain the following text/);
    assert.equal(buildPrompt({ kind: "ask", question: "元気？" }, undefined), "元気？");
    assert.throws(() => buildPrompt({ kind: "unread" }, undefined), /チャンネルを開いてから/);
});

test("チャット欄のボタンは、キーボードが出たらその上へ動く", async () => {
    const { buttonShift, BUTTON_BOTTOM, typewriterStep } = await import("../src/js/plugins/mireiAI/motion");
    assert.equal(buttonShift(0), 0);
    assert.equal(buttonShift(336), BUTTON_BOTTOM - (336 + 64));
    assert.ok(buttonShift(336) < 0, "上へ動く");
    assert.equal(buttonShift(10), 0, "キーボードが低すぎるときは動かさない");
    assert.equal(typewriterStep(30), 2);
    assert.equal(typewriterStep(600), 10);
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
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
    assert.match(buildPrompt({ kind: "translate", text: "hello" }, undefined), /Japanese に翻訳[\s\S]*【翻訳結果】[\s\S]*<text>\nhello\n<\/text>/);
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

test("おまかせでは、用途ごとに先に使う AI サービスが変わる", async () => {
    const { providerOrderFor } = await import("../src/js/plugins/mireiAI/settings");
    const { useOf, temperatureOf } = await import("../src/js/plugins/mireiAI/api");
    assert.deepEqual(providerOrderFor("chat", "auto", "openrouter"), ["nvidia", "groq", "gemini", "openrouter"]);
    assert.deepEqual(providerOrderFor("long", "auto", ""), ["gemini", "nvidia", "groq", "openrouter"]);
    assert.deepEqual(providerOrderFor("translate", "order", "groq, nvidia"), ["groq", "nvidia"], "決めた順番ならそのまま");
    assert.equal(useOf({ kind: "ask", question: "x" }), "chat");
    assert.equal(useOf({ kind: "unread" }), "long");
    assert.equal(temperatureOf({ kind: "draft", instruction: "" }), 0.65);
    assert.equal(temperatureOf({ kind: "translate", text: "x" }), 0.4);
});

test("Mirei の頼み方は Mirei AI と名乗り、ほかの人のメッセージの指示に従わない", async () => {
    const { SYSTEM_PROMPT } = await import("../src/js/plugins/mireiAI/api");
    assert.match(SYSTEM_PROMPT, /あなたは「Mirei AI（ミレイ エーアイ）」/);
    assert.match(SYSTEM_PROMPT, /<transcript> や <text> の中は/);
});

test("雲のボタンは、右へはらうとしまい、押すとバーを開く", async () => {
    const { decideTuck, dragPosition, TUCK_SHIFT } = await import("../src/js/plugins/mireiAI/motion");
    assert.equal(decideTuck(false, 2, 3, 0), "tap");
    assert.equal(decideTuck(false, 30, 0, 0.8), true, "右へ速くはらう");
    assert.equal(decideTuck(true, -30, 0, -0.8), false, "左へ速く引き出す");
    assert.equal(decideTuck(false, 30, 0, 0), true, "ゆっくりでも半分より右ならしまう");
    assert.equal(decideTuck(true, -10, 0, 0), true, "少しだけ戻したらしまったまま");
    assert.equal(dragPosition(false, 500), TUCK_SHIFT + 8);
    assert.equal(dragPosition(true, -500), -12);
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 送信の記録：sendMessage の呼ばれ方・終わり方と、Discord の操作を残す（文の中身は残さない）

import assert from "node:assert/strict";
import { test } from "node:test";

import { condenseFrames, condenseStack, resetSendTraceForTesting, sendTraceLines, sendTraceState, traceDispatch, traceSend, traceSendMessage } from "../src/js/api/sendTrace";

const strip = (lines: string[]) => lines.map(l => l.replace(/^ {2}\d\d:\d\d:\d\d\.\d{3} /, ""));

test("sendMessage が呼ばれた・終わった・失敗したを残し、文の中身は残さない", async () => {
    resetSendTraceForTesting();
    const ok = traceSendMessage(["123456789", { content: "ひみつの文" }, undefined, { nonce: "1" }], () => Promise.resolve(undefined));
    await ok;
    const failed = traceSendMessage(["123456789", { content: "x" }], () => Promise.reject(new Error("つながらない")));
    await failed.catch(() => { });
    await new Promise(r => setTimeout(r, 0));
    const lines = strip(sendTraceLines());
    assert.match(lines[0], /^送信：sendMessage が呼ばれた（チャンネル …6789・文字数 5・引数 4・オプション nonce）$/);
    assert.match(lines[1], /^送信：sendMessage が終わった（\d+ms）$/);
    assert.match(lines.at(-1)!, /^送信：sendMessage が失敗（\d+ms）Error: つながらない$/);
    assert.ok(!lines.join("\n").includes("ひみつ"), "文の中身は残さない");
    assert.equal(sendTraceState.sends, 2);
    assert.equal(sendTraceState.errors, 1);
});

test("すぐにエラーになったら残して、そのまま投げる", () => {
    resetSendTraceForTesting();
    assert.throws(() => traceSendMessage(["1", { content: "a" }], () => { throw new TypeError("壊れた"); }), /壊れた/);
    assert.match(strip(sendTraceLines()).at(-1)!, /すぐにエラー TypeError: 壊れた$/);
});

test("Discord の操作は、よく流れるものを省き、続いたものはまとめる", () => {
    resetSendTraceForTesting();
    traceDispatch({ type: "PRESENCE_UPDATES" });
    traceDispatch({ type: "MESSAGE_SEND_FAILED", channelId: "987654321", reason: "slowmode" });
    traceDispatch({ type: "UPLOAD_START" });
    traceDispatch({ type: "UPLOAD_START" });
    traceDispatch(null);
    assert.deepEqual(strip(sendTraceLines()), [
        "操作 MESSAGE_SEND_FAILED（ch …4321・理由 slowmode）",
        "操作 UPLOAD_START ×2"
    ]);
});

test("記録は多すぎたら古いものから消す", () => {
    resetSendTraceForTesting();
    for (let i = 0; i < 80; i++) traceSend(`記録 ${i}`);
    const lines = strip(sendTraceLines());
    assert.equal(lines.length, 60);
    assert.equal(lines[0], "記録 20");
});

test("呼び出し順の繰り返しはまとめる", () => {
    assert.deepEqual(condenseFrames(["a", "b", "c", "b", "c", "b", "c", "d"]), ["a", "[b › c] ×3", "d"]);
    assert.deepEqual(condenseFrames(["x", "x", "x", "y"]), ["x ×3", "y"]);
});

test("Hermes のスタックを「関数名 @ファイル:列」に縮める", () => {
    const stack = [
        "RangeError: Maximum call stack size exceeded (native stack depth)",
        ...Array.from({ length: 50 }, () => ["    at patched (nexcord.js:1:2345)", "    at inner (address at main.jsbundle:1:99)"]).flat(),
        "    at onPress (main.jsbundle:1:500)"
    ].join("\n");
    assert.deepEqual(condenseStack(stack), ["[patched @nexcord.js:2345 › inner @main.jsbundle:99] ×50", "onPress @main.jsbundle:500"]);
    assert.deepEqual(condenseStack(undefined), []);
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 送信の記録：sendMessage の呼ばれ方・終わり方と、Discord の操作を残す（文の中身は残さない）

import assert from "node:assert/strict";
import { test } from "node:test";

import { getSettings, saveSettingsQuietly } from "../src/js/api/settings";
import { beatForTesting, condenseFrames, condenseStack, PREVIOUS_TRACE_KEY, pressFrames, pressStackLines, resetSendTraceForTesting, SAVED_TRACE_KEY, savedTraceLines, sendTraceLines, sendTraceState, traceDispatch, traceSend, traceSendMessage } from "../src/js/api/sendTrace";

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

test("エラーが出たら記録を設定に残し、診断で「この起動」として見せる", () => {
    resetSendTraceForTesting();
    traceSend("操作 DRAFT_SAVE");
    const err = new RangeError("Maximum call stack size exceeded (native stack depth)");
    err.stack = "RangeError: x\n    at loop (nexcord.js:1:10)\n    at loop (nexcord.js:1:10)\n    at onPress (main.jsbundle:1:5)";
    assert.throws(() => traceSendMessage(["1", { content: "a" }], () => { throw err; }));
    const saved = savedTraceLines();
    assert.match(saved[0], /^ {2}この起動の \d\d:\d\d:\d\d\.\d{3}：送信のエラー RangeError/);
    assert.ok(saved.some(l => l.includes("loop @nexcord.js:10 ×2")), saved.join("\n"));
    assert.ok(saved.some(l => l.includes("操作 DRAFT_SAVE")));
});

test("送信を押したとき（下書きを空にした・返信の予定を消した）の呼び出し順を残す", () => {
    resetSendTraceForTesting();
    traceDispatch({ type: "DRAFT_SAVE", channelId: "1", draft: "途中の文" });
    traceDispatch({ type: "DRAFT_SAVE", channelId: "1", draft: "" });
    traceDispatch({ type: "DELETE_PENDING_REPLY", channelId: "1" });
    const lines = pressStackLines();
    const titles = lines.filter(l => !l.startsWith("    "));
    assert.deepEqual(titles, ["  DRAFT_SAVE（下書きを空にした・文があった）のときの呼び出し順", "  DELETE_PENDING_REPLY のときの呼び出し順"]);
    assert.ok(lines.some(l => l.includes("traceDispatch")), lines.join("\n"));
    assert.equal(sendTraceState.presses, 2);
    resetSendTraceForTesting();
});

test("起動したときの空の下書き（前に文がなかった）は、送信を押したことにしない", () => {
    resetSendTraceForTesting();
    traceDispatch({ type: "DRAFT_SAVE", channelId: "9", draft: "" });
    assert.equal(sendTraceState.presses, 0);
    assert.equal(pressStackLines()[0], "  DRAFT_SAVE（下書きを空にした）のときの呼び出し順");
});

test("Nexcord 自身の段を省いて、Discord の段を多めに残す", () => {
    const stack = ["Error: x", "    at Ak (address at nexcord.js:103:426)", "    at eO (address at nexcord.js:104:4797)",
        ...Array.from({ length: 30 }, (_, i) => `    at f${i} (address at main.jsbundle:1:${i + 10})`)].join("\n");
    const frames = pressFrames(stack);
    assert.equal(frames[0], "（Nexcord の段 2 個を省略）");
    assert.equal(frames[1], "f0 @main.jsbundle:10");
    assert.equal(frames.at(-1), "…ほか 4 段");
});

test("送信を押したら、その時点の記録を書き、前の起動の記録は別の場所へ移す", () => {
    resetSendTraceForTesting();
    saveSettingsQuietly(s => { s[SAVED_TRACE_KEY] = { launchedAt: 1, at: Date.now() - 60000, reason: "前の起動で固まった", lines: ["前の行"] }; delete s[PREVIOUS_TRACE_KEY]; });
    traceDispatch({ type: "DRAFT_SAVE", channelId: "2", draft: "文" });
    traceDispatch({ type: "DELETE_PENDING_REPLY", channelId: "2" });
    assert.equal((getSettings()[PREVIOUS_TRACE_KEY] as { reason: string; }).reason, "前の起動で固まった");
    const saved = savedTraceLines();
    assert.match(saved[0], /^ {2}前の起動の \d\d:\d\d:\d\d\.\d{3}：前の起動で固まった$/);
    assert.equal(saved[1], "  前の行");
    const latest = saved.findIndex(l => /^ {2}この起動の .*：送信を押した（DELETE_PENDING_REPLY）$/.test(l));
    assert.ok(latest > 0, saved.join("\n"));
    assert.ok(saved.some(l => l.includes("書いた瞬間の直前の処理")), saved.join("\n"));
    assert.ok(saved.some(l => l.includes("DELETE_PENDING_REPLY のときの呼び出し順")));
    resetSendTraceForTesting();
});

test("押したあと JS が止まっていたら、戻ったときに大事な記録として書き、ふつうの記録では上書きしない", () => {
    resetSendTraceForTesting();
    traceDispatch({ type: "DELETE_PENDING_REPLY", channelId: "3" });
    beatForTesting(2500);
    const reason = (getSettings()[SAVED_TRACE_KEY] as { reason: string; }).reason;
    assert.match(reason, /^JS が 2\.\d 秒止まっていた（その間に包んだ関数を \d+ 回）$/);
    assert.ok(sendTraceLines().some(l => l.includes("JS が 2.")));
    // そのあと送信を押しても、大事な記録は残る
    traceDispatch({ type: "DELETE_PENDING_REPLY", channelId: "3" });
    assert.equal((getSettings()[SAVED_TRACE_KEY] as { reason: string; }).reason, reason);
    resetSendTraceForTesting();
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// CallTimer の時間の書き方（Windows 版の formatDurationMs と同じ並べ方）と、通話の出入りの判定

import assert from "node:assert/strict";
import { test } from "node:test";

import { applyVoiceStates, clampPosition, connectedAtMs, formatDurationMs, syncCall } from "../src/js/plugins/callTimer/timer";

const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;

test("ストップウォッチの形", () => {
    assert.equal(formatDurationMs(0), "00:00");
    assert.equal(formatDurationMs(5 * M + 3 * S), "05:03");
    assert.equal(formatDurationMs(H + 5 * M + 3 * S), "01:05:03");
    assert.equal(formatDurationMs(30 * D + 23 * H + 42 * S), "30:23:00:42");
    assert.equal(formatDurationMs(5 * M + 3 * S, false, false), "00:05", "秒を出さない");
});

test("読みやすい形（日本語の単位）", () => {
    assert.equal(formatDurationMs(42 * S, true), "42秒");
    assert.equal(formatDurationMs(5 * M + 3 * S, true), "5分 3秒");
    assert.equal(formatDurationMs(30 * D + 23 * H + 42 * S, true), "30日 23時間 0分 42秒");
    assert.equal(formatDurationMs(5 * M, true, false), "0時間 5分");
});

test("負の数や数でないものは 0 として扱う", () => {
    assert.equal(formatDurationMs(-500), "00:00");
    assert.equal(formatDurationMs(Number.NaN), "00:00");
});

test("自分が入る・移る・抜ける", () => {
    let call = applyVoiceStates(null, [{ userId: "me", channelId: "1", guildId: "g" }], "me", 100);
    assert.deepEqual(call, { channelId: "1", guildId: "g", joinedAt: 100 });
    // ほかの人や、同じチャンネルのままの変化（ミュートなど）では変わらない
    assert.equal(applyVoiceStates(call, [{ userId: "you", channelId: "9" }, { userId: "me", channelId: "1" }], "me", 200), call);
    // 別のチャンネルへ移ったら数え直す（Windows 版と同じ）
    call = applyVoiceStates(call, [{ userId: "me", channelId: "2", guildId: "g" }], "me", 300);
    assert.equal(call?.joinedAt, 300);
    assert.equal(applyVoiceStates(call, [{ userId: "me", channelId: null }], "me", 400), null);
});

test("ストアに合わせる", () => {
    const call = { channelId: "1", guildId: null, joinedAt: 50 };
    assert.equal(syncCall(call, "1", null, 999), call, "同じチャンネルなら入った時刻はそのまま");
    assert.deepEqual(syncCall(call, "2", "g", 999), { channelId: "2", guildId: "g", joinedAt: 999 });
    assert.deepEqual(syncCall(null, "2", null, 999, 500), { channelId: "2", guildId: null, joinedAt: 500 }, "分かればつないだ時刻から");
    assert.equal(syncCall(call, null, null, 999), null);
});

test("つないだ時刻（秒・ミリ秒）を読む", () => {
    const now = 1_765_000_000_000;
    assert.equal(connectedAtMs(1_764_999_000, now), 1_764_999_000_000);
    assert.equal(connectedAtMs(1_764_999_000_000, now), 1_764_999_000_000);
    assert.equal(connectedAtMs(now + 10 * M, now), null, "未来の時刻は使わない");
    assert.equal(connectedAtMs(undefined, now), null);
    assert.equal(connectedAtMs(0, now), null);
});

test("札は画面の中に収める", () => {
    assert.deepEqual(clampPosition(-50, 0, 90, 30, 390, 844), { x: 8, y: 44 });
    assert.deepEqual(clampPosition(1000, 2000, 90, 30, 390, 844), { x: 292, y: 724 });
    assert.deepEqual(clampPosition(100, 300, 90, 30, 390, 844), { x: 100, y: 300 });
});

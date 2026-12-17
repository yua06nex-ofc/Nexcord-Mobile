/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// BetterSessions の、新しいログインの見分け方と名前の付け方

import assert from "node:assert/strict";
import { test } from "node:test";

import { defaultSessionName, diffSessions, formatSessionTime, markAllSeen, osColor, readSaved, readSessions, type Session, sessionTitle } from "../src/js/plugins/betterSessions/sessions";

const session = (id: string, os = "iOS", platform = "Discord iOS"): Session => ({
    id_hash: id,
    approx_last_used_time: "2026-12-14T04:05:00Z",
    client_info: { os, platform, location: "Tokyo, Japan" }
});

test("初めて使うときは、今ある端末を覚えるだけで知らせない", () => {
    const { next, fresh } = diffSessions({}, [session("a"), session("b")], true);
    assert.deepEqual(fresh, []);
    assert.deepEqual(next, { a: { name: "", isNew: false }, b: { name: "", isNew: false } });
});

test("知らない端末は新しいとして知らせる。消えた端末は忘れる", () => {
    const saved = { a: { name: "自分の iPhone", isNew: false }, gone: { name: "", isNew: false } };
    const { next, fresh } = diffSessions(saved, [session("a"), session("c", "Windows", "Discord Client")], false);
    assert.deepEqual(fresh.map(s => s.id_hash), ["c"]);
    assert.deepEqual(next, { a: { name: "自分の iPhone", isNew: false }, c: { name: "", isNew: true } });
});

test("一覧を取り損ねたら何も忘れない", () => {
    const saved = { a: { name: "x", isNew: false } };
    assert.deepEqual(diffSessions(saved, [], false).next, saved);
});

test("見たら「新しい」の印を消す", () => {
    assert.deepEqual(markAllSeen({ a: { name: "x", isNew: true } }), { a: { name: "x", isNew: false } });
});

test("名前（自分で付けた名前には * を付ける）", () => {
    assert.equal(defaultSessionName({ os: "Windows", platform: "Chrome" }), "Windows · Chrome");
    assert.equal(defaultSessionName(undefined), "不明 · 不明");
    assert.equal(sessionTitle(session("a"), {}), "iOS · Discord iOS");
    assert.equal(sessionTitle(session("a"), { a: { name: "仕事用", isNew: false } }), "仕事用*");
});

test("OS ごとの色（Windows 版と同じ）", () => {
    assert.equal(osColor("Windows"), "#55a6ef");
    assert.equal(osColor("iOS"), "");
    assert.equal(osColor("TempleOS"), "#f3799a");
});

test("保存されていたもの・API の答えを、正しい形だけ読む", () => {
    assert.deepEqual(readSaved({ a: { name: "x", isNew: true }, b: null, c: { name: 3 } }), { a: { name: "x", isNew: true }, c: { name: "", isNew: false } });
    assert.deepEqual(readSaved("x"), {});
    assert.deepEqual(readSessions({ user_sessions: [session("a"), { id_hash: 1 }, null] }).map(s => s.id_hash), ["a"]);
    assert.deepEqual(readSessions(null), []);
});

test("日時の書き方", () => {
    const local = new Date(2026, 11, 14, 13, 5);
    assert.equal(formatSessionTime(local), "2026/12/14 13:05");
    assert.equal(formatSessionTime(local.toISOString()), "2026/12/14 13:05");
    assert.equal(formatSessionTime("こわれた"), "");
    assert.equal(formatSessionTime(undefined), "");
});

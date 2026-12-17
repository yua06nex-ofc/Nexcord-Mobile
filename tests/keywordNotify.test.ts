/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// KeywordNotify の当てはめ（Windows 版と同じ決め方か）と、一覧の整理

import assert from "node:assert/strict";
import { test } from "node:test";

import { addToLog, findMatchingEntry, formatLogTime, type KeywordEntry, ListType, type LoggedMessage, matchesEntry, type MessageLike, newEntry, normalizeEntries, regexError, safeMatchesRegex, splitHighlight } from "../src/js/plugins/keywordNotify/match";

const entry = (patch: Partial<KeywordEntry>): KeywordEntry => ({ ...newEntry(), ...patch });
const msg = (patch: Partial<MessageLike> = {}): MessageLike => ({ content: "Nexcord の新しいリリース", channel_id: "20", author: { id: "10" }, ...patch });

test("正規表現で当てはめる。大文字と小文字の区別も選べる", () => {
    assert.equal(matchesEntry(entry({ regex: "リリース" }), msg()), true);
    assert.equal(matchesEntry(entry({ regex: "nexcord" }), msg()), false);
    assert.equal(matchesEntry(entry({ regex: "nexcord", ignoreCase: true }), msg()), true);
    assert.equal(matchesEntry(entry({ regex: "^Nexcord|締め切り" }), msg()), true);
    assert.equal(matchesEntry(entry({ regex: "" }), msg()), false, "空のキーワードは当てはまらない");
});

test("壊れた正規表現でも落ちない", () => {
    assert.equal(safeMatchesRegex("abc", "(", ""), false);
    assert.equal(safeMatchesRegex(undefined, "a", ""), false);
    assert.equal(matchesEntry(entry({ regex: "[" }), msg()), false);
    assert.notEqual(regexError("("), null);
    assert.equal(regexError("a|b"), null);
});

test("埋め込みの題名・説明・項目にも当てはめる", () => {
    const embeds = [{ title: "お知らせ", description: "なし", fields: [{ name: "版", value: "v0.2 リリース予定" }] }];
    assert.equal(matchesEntry(entry({ regex: "予定" }), msg({ content: "", embeds })), true);
    assert.equal(matchesEntry(entry({ regex: "お知らせ" }), msg({ content: "", embeds })), true);
    assert.equal(matchesEntry(entry({ regex: "ありません" }), msg({ content: "", embeds })), false);
});

test("許可リスト・除外リストと、両方に当てはまったときの優先", () => {
    const base = { regex: "リリース" };
    assert.equal(matchesEntry(entry({ ...base, whitelist: ["99"] }), msg()), false, "許可リストにないところは見ない");
    assert.equal(matchesEntry(entry({ ...base, whitelist: ["20"] }), msg()), true, "チャンネル ID");
    assert.equal(matchesEntry(entry({ ...base, whitelist: ["30"] }), msg(), "30"), true, "サーバー ID");
    assert.equal(matchesEntry(entry({ ...base, blacklist: ["10"] }), msg()), false, "送った人の ID");
    const both = { ...base, whitelist: ["20"], blacklist: ["10"] };
    assert.equal(matchesEntry(entry({ ...both, listPriority: ListType.BlackList }), msg()), false);
    assert.equal(matchesEntry(entry({ ...both, listPriority: ListType.Whitelist }), msg()), true);
    assert.equal(matchesEntry(entry({ ...base, whitelist: ["", "  "] }), msg()), true, "空の ID は数えない");
});

test("ボットは無視できる。許可リストに入れたボットは見る", () => {
    const bot = msg({ author: { id: "77", bot: true } });
    assert.equal(matchesEntry(entry({ regex: "リリース", ignoreBots: true }), bot), false);
    assert.equal(matchesEntry(entry({ regex: "リリース", ignoreBots: false }), bot), true);
    assert.equal(matchesEntry(entry({ regex: "リリース", ignoreBots: true, whitelist: ["77"] }), bot), true);
});

test("最初に当てはまった項目を返す", () => {
    const list = [entry({ regex: "ない" }), entry({ regex: "新しい" }), entry({ regex: "リリース" })];
    assert.equal(findMatchingEntry(list, msg())?.regex, "新しい");
    assert.equal(findMatchingEntry([], msg()), undefined);
});

test("古い形（listIds・listType）を、いまの形にそろえる", () => {
    const list = normalizeEntries([
        { regex: "a", ignoreCase: true, listIds: ["1"], listType: ListType.Whitelist },
        { regex: "b", listIds: ["2"], listType: ListType.BlackList },
        null,
        "壊れた項目"
    ], true);
    assert.equal(list.length, 2);
    assert.deepEqual(list[0].whitelist, ["1"]);
    assert.deepEqual(list[1].blacklist, ["2"]);
    assert.equal(list[0].ignoreBots, true, "なければ初期値");
    assert.equal(list[1].listPriority, ListType.BlackList);
    assert.equal("listIds" in list[0], false);
    assert.deepEqual(normalizeEntries("x", true), []);
});

test("当てはまった部分を分ける（強調して出すため）", () => {
    assert.deepEqual(splitHighlight("今日はリリースの日", [entry({ regex: "リリース" })]), ["今日は", "リリース", "の日"]);
    assert.deepEqual(splitHighlight("ABC abc", [entry({ regex: "abc", ignoreCase: true })]), ["", "ABC", " abc"]);
    assert.deepEqual(splitHighlight("なし", [entry({ regex: "(" }), entry({ regex: "" })]), ["なし", "", ""]);
});

test("一覧は同じものを足さず、新しい順で上限まで", () => {
    const m = (id: string, t: string): LoggedMessage => ({ id, channelId: "1", content: id, authorId: "2", authorName: "a", timestamp: t });
    let log: LoggedMessage[] = [];
    log = addToLog(log, m("a", "2026-12-14T10:00:00Z"), 2);
    log = addToLog(log, m("b", "2026-12-14T12:00:00Z"), 2);
    assert.deepEqual(log.map(x => x.id), ["b", "a"]);
    const same = addToLog(log, m("a", "2026-12-14T10:00:00Z"), 2);
    assert.equal(same, log, "同じメッセージなら変えない");
    log = addToLog(log, m("c", "2026-12-14T11:00:00Z"), 2);
    assert.deepEqual(log.map(x => x.id), ["b", "c"]);
});

test("一覧の日時は、今日なら時刻だけ", () => {
    const now = new Date(2026, 11, 14, 18, 0);
    assert.equal(formatLogTime(new Date(2026, 11, 14, 9, 5).toISOString(), now), "09:05");
    assert.equal(formatLogTime(new Date(2026, 10, 3, 21, 30).toISOString(), now), "11/3 21:30");
    assert.equal(formatLogTime(new Date(2025, 0, 2, 7, 0).toISOString(), now), "2025/1/2 07:00");
    assert.equal(formatLogTime("こわれた日時", now), "");
});

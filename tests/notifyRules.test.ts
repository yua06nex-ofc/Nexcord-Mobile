/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { findRule, isQuietAt, matchRule, Rule, splitList } from "../src/js/plugins/nexcordNotifyRules/rules";

const rule = (patch: Partial<Rule>): Rule => ({ id: "1", name: "r", enabled: true, keywords: "", users: "", places: "", priority: false, ...patch });
const msg = { content: "Nexcord の新しいリリース", authorId: "10", channelId: "20", guildId: "30" };

test("区切りはカンマ・読点・改行", () => {
    assert.deepEqual(splitList("a, b、c\nd,,"), ["a", "b", "c", "d"]);
});

test("条件はすべて満たす必要がある", () => {
    assert.equal(matchRule(rule({ keywords: "リリース" }), msg), true);
    assert.equal(matchRule(rule({ keywords: "nexcord", users: "10" }), msg), true);
    assert.equal(matchRule(rule({ keywords: "nexcord", users: "11" }), msg), false);
    assert.equal(matchRule(rule({ places: "30" }), msg), true);
    assert.equal(matchRule(rule({ places: "99" }), msg), false);
});

test("空のルールと無効なルールは当てはまらない", () => {
    assert.equal(matchRule(rule({}), msg), false);
    assert.equal(matchRule(rule({ keywords: "リリース", enabled: false }), msg), false);
});

test("おやすみ時間（日をまたぐ場合も）", () => {
    const at = (h: number, m: number) => new Date(2026, 11, 12, h, m);
    const s = { quietHours: true, quietStart: "23:00", quietEnd: "07:00" };
    assert.equal(isQuietAt(s, at(23, 30)), true);
    assert.equal(isQuietAt(s, at(6, 59)), true);
    assert.equal(isQuietAt(s, at(7, 0)), false);
    assert.equal(isQuietAt({ ...s, quietHours: false }, at(23, 30)), false);
    assert.equal(isQuietAt({ ...s, quietStart: "25:00" }, at(23, 30)), false);
});

test("おやすみ時間中は優先ルールだけ", () => {
    const rules = [rule({ id: "a", keywords: "リリース" }), rule({ id: "b", keywords: "nexcord", priority: true })];
    assert.equal(findRule(rules, msg, false)?.id, "a");
    assert.equal(findRule(rules, msg, true)?.id, "b");
});

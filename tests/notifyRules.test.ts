/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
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

import { avatarUrl, defaultAvatarIndex, displayName, notificationBody, notificationTitle } from "../src/js/plugins/nexcordNotifyRules/format";

test("通知の見出しと本文は Windows 版と同じ形", () => {
    assert.equal(notificationTitle("ネクス", ""), "ネクス（通知ルール）");
    assert.equal(notificationBody("鯖", "general", "やあ"), "鯖 #general: やあ");
    assert.equal(notificationBody(undefined, undefined, ""), "DM: 添付ファイル");
    assert.equal(notificationBody(undefined, undefined, "あ".repeat(200)), `DM: ${"あ".repeat(180)}…`);
    assert.equal(displayName(undefined, { global_name: "", username: "nex" }), "nex");
    assert.equal(displayName("友", { username: "nex" }), "友");
});

test("既定のアバターの番号は Discord の決まりと同じ", () => {
    for (const id of ["80351110224678912", "1234567890123456789", "999999999999999999", "0"]) {
        assert.equal(defaultAvatarIndex(id), Number((BigInt(id) >> BigInt(22)) % BigInt(6)), id);
    }
    assert.equal(defaultAvatarIndex("1", "1337"), 2);
    assert.equal(avatarUrl({ id: "1", avatar: "abc" }), "https://cdn.discordapp.com/avatars/1/abc.png?size=128");
    assert.equal(avatarUrl({ id: "1", discriminator: "0004" }), "https://cdn.discordapp.com/embed/avatars/4.png");
    assert.equal(avatarUrl(undefined), undefined);
});

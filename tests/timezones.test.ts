/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Timezones の時刻と時間帯の処理（Windows 版と同じ決め方か）

import assert from "node:assert/strict";
import { test } from "node:test";

import { COMMON_TIMEZONES, describeTime, filterTimezones, formatInZone, formatOffset, isValidTimezone, listTimezones, offsetMinutes, parseDatabaseList, resolveTimezone, timezoneLabel, zoneAbbreviation } from "../src/js/plugins/timezones/time";

const at = Date.UTC(2026, 11, 14, 6, 5); // 東京では 15:05

test("時間帯の名前を確かめる", () => {
    assert.equal(isValidTimezone("Asia/Tokyo"), true);
    assert.equal(isValidTimezone("Mars/Olympus"), false);
    assert.equal(isValidTimezone(""), false);
    assert.equal(isValidTimezone(42), false);
    for (const tz of COMMON_TIMEZONES) assert.equal(isValidTimezone(tz), true, tz);
    assert.ok(listTimezones().includes("Asia/Tokyo"));
    assert.ok(listTimezones().includes("UTC"));
});

test("その時間帯の時刻", () => {
    assert.equal(formatInZone("Asia/Tokyo", at, { hour: "numeric", minute: "numeric" }, "en-US", true), "15:05");
    assert.equal(formatInZone("America/New_York", at, { hour: "numeric", minute: "numeric" }, "en-US", true), "01:05");
    assert.match(formatInZone("Asia/Tokyo", at, { hour: "numeric", minute: "numeric" }, "en-US", false) ?? "", /3:05\sPM/);
    assert.equal(formatInZone("Mars/Olympus", at, { hour: "numeric" }, "en-US", true), null);
});

test("UTC からのずれ", () => {
    assert.equal(offsetMinutes("Asia/Tokyo", at), 540);
    assert.equal(offsetMinutes("America/New_York", at), -300);
    assert.equal(offsetMinutes("Asia/Kolkata", at), 330);
    assert.equal(offsetMinutes("UTC", at), 0);
    assert.equal(formatOffset(540), "UTC+9");
    assert.equal(formatOffset(-210), "UTC−3:30");
    assert.equal(formatOffset(0), "UTC±0");
    assert.equal(formatOffset(null), "");
    assert.equal(timezoneLabel("Asia/Tokyo", at), "Asia/Tokyo（UTC+9）");
});

test("時間帯の短い名前", () => {
    assert.equal(zoneAbbreviation("Asia/Tokyo", at, "en-US"), "GMT+9");
    assert.equal(zoneAbbreviation("Mars/Olympus", at, "en-US"), "");
});

test("検索で絞る", () => {
    const list = ["Asia/Tokyo", "America/New_York", "Europe/Berlin"];
    assert.deepEqual(filterTimezones(list, "tokyo"), ["Asia/Tokyo"]);
    assert.deepEqual(filterTimezones(list, "new york"), ["America/New_York"]);
    assert.deepEqual(filterTimezones(list, "  "), list);
});

test("その人の時間帯の決め方（Windows 版の resolveUserTimezone と同じ）", () => {
    const local = { a: "Asia/Tokyo", c: "Europe/Berlin" };
    const db = { a: "America/New_York", b: "Asia/Seoul" };
    const off = { useDatabase: false, preferDatabaseOverLocal: true };
    const prefer = { useDatabase: true, preferDatabaseOverLocal: true };
    const localFirst = { useDatabase: true, preferDatabaseOverLocal: false };
    assert.equal(resolveTimezone("a", local, db, off), "Asia/Tokyo");
    assert.equal(resolveTimezone("b", local, db, off), null);
    assert.equal(resolveTimezone("a", local, db, prefer), "America/New_York");
    assert.equal(resolveTimezone("c", local, db, prefer), "Europe/Berlin", "データベースになければ自分で決めたもの");
    assert.equal(resolveTimezone("a", local, db, localFirst), "Asia/Tokyo");
    assert.equal(resolveTimezone("b", local, db, localFirst), "Asia/Seoul");
});

test("表示の決め方（現地・時間帯の名前）", () => {
    const options = { twentyFourHour: true, showTimezoneInfo: true, showLocalTimezone: false, locale: "en-US" };
    const same = describeTime("Asia/Tokyo", at, "Asia/Tokyo", options);
    assert.equal(same.isLocal, true);
    assert.equal(same.label, "現地");
    assert.match(same.long, /自分と同じ時間帯/);
    const other = describeTime("Asia/Tokyo", at, "Europe/Berlin", options);
    assert.equal(other.label, "15:05 GMT+9");
    assert.equal(describeTime("Asia/Tokyo", at, "Asia/Tokyo", { ...options, showLocalTimezone: true }).label, "15:05 GMT+9");
    assert.equal(describeTime("Asia/Tokyo", at, "Asia/Tokyo", { ...options, showTimezoneInfo: false }).label, "15:05");
});

test("データベースの一覧を読む", () => {
    const list = parseDatabaseList({ "123456789012345678": { timezone: "Asia/Tokyo" }, "223456789012345678": { timezone: null }, "not-an-id": { timezone: "UTC" } });
    assert.deepEqual(list, { "123456789012345678": "Asia/Tokyo", "223456789012345678": null });
    assert.deepEqual(parseDatabaseList(null), {});
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// AnonymiseFileNames の新しいファイル名の作り方（Windows 版と同じ方法と拡張子の扱い）

import assert from "node:assert/strict";
import { test } from "node:test";

import { anonymiseName, extensionOf, formatDate, type NameOptions, RANDOM_CHARS } from "../src/js/plugins/anonymiseFileNames/names";

const base: NameOptions = { method: "random", randomisedLength: 7, consistent: "image", dateFormat: "YYYY-MM-DD_HH-mm-ss-SSS", spoilerMessages: false };
const now = new Date(2026, 11, 14, 9, 5, 7, 42);

test("拡張子の取り出し（.tar.gz もひとまとまり）", () => {
    assert.equal(extensionOf("photo.JPG"), ".JPG");
    assert.equal(extensionOf("backup.tar.gz"), ".tar.gz");
    assert.equal(extensionOf("a.b.c.png"), ".png");
    assert.equal(extensionOf("README"), "");
});

test("ランダムな文字（長さと使う文字）", () => {
    const name = anonymiseName("photo.jpg", base, now);
    assert.match(name, /^[0-9bdfhjkmnpqrstvwxz]{7}\.jpg$/);
    assert.equal(anonymiseName("a.png", { ...base, randomisedLength: 3 }, now, () => 0), `${RANDOM_CHARS[0].repeat(3)}.png`);
    assert.equal(anonymiseName("a.png", { ...base, randomisedLength: 2 }, now, () => 0.9999).length, 2 + 4);
    assert.equal(anonymiseName("a.png", { ...base, randomisedLength: 0 }, now).length, 7 + 4, "0 以下なら初期値の 7");
});

test("決まった名前・タイムスタンプ・日付", () => {
    assert.equal(anonymiseName("photo.jpg", { ...base, method: "consistent", consistent: "image" }, now), "image.jpg");
    assert.equal(anonymiseName("photo.jpg", { ...base, method: "consistent", consistent: "" }, now), "image.jpg", "空なら image");
    assert.equal(anonymiseName("photo.jpg", { ...base, method: "consistent", consistent: "a/b" }, now), "a_b.jpg", "使えない文字は _ にする");
    assert.equal(anonymiseName("photo.jpg", { ...base, method: "timestamp" }, now), `${now.getTime()}.jpg`);
    assert.equal(anonymiseName("photo.jpg", { ...base, method: "date" }, now), "2026-12-14_09-05-07-042.jpg");
    assert.equal(anonymiseName("photo.jpg", { ...base, method: "date", dateFormat: "" }, now), `${now.getTime()}.jpg`, "空の書式ならタイムスタンプ");
});

test("日付の書式", () => {
    assert.equal(formatDate("YYYYMMDD-HHmmss.SSS", now), "20261214-090507.042");
    assert.equal(formatDate("固定", now), "固定");
});

test("ネタバレの印", () => {
    assert.equal(anonymiseName("photo.jpg", { ...base, method: "consistent", spoilerMessages: true }, now), "SPOILER_image.jpg");
    assert.equal(anonymiseName("SPOILER_photo.jpg", { ...base, method: "consistent" }, now), "SPOILER_image.jpg", "もとからネタバレなら印を残す");
    assert.equal(anonymiseName("SPOILER_photo.jpg", { ...base, method: "consistent", spoilerMessages: true }, now), "SPOILER_image.jpg", "二重に付けない");
});

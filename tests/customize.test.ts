/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// カスタマイズの画面の計算：いまの色・背景の種類・種類を変えるときの設定・プレビューのグラデーション

import assert from "node:assert/strict";
import { test } from "node:test";

import { PRESETS } from "../src/js/theme/colors";
import { backgroundMode, DISCORD_COLORS, gradientBands, modePatch, themeColors, themeName, visibleKeys } from "../src/js/ui/customizeModel";

test("テーマの色", () => {
    assert.deepEqual(themeColors({ preset: "discord", customBase: "", customAccent: "" }), DISCORD_COLORS);
    assert.deepEqual(themeColors({ preset: "custom", customBase: "#112233", customAccent: "#abcdef" }), { base: "#112233", accent: "#abcdef" });
    assert.deepEqual(themeColors({ preset: "custom", customBase: "ちがう", customAccent: "#abcdef" }), { base: PRESETS.nexcord.base, accent: "#abcdef" });
    assert.deepEqual(themeColors({ preset: "sakura", customBase: "", customAccent: "" }), { base: PRESETS.sakura.base, accent: PRESETS.sakura.accent });
    assert.deepEqual(themeColors({ preset: "知らない", customBase: "", customAccent: "" }), { base: PRESETS.nexcord.base, accent: PRESETS.nexcord.accent });
    assert.equal(themeName("discord"), "Discord 標準");
    assert.equal(themeName("custom"), "カスタム");
    assert.equal(themeName("sakura"), "さくら", "名前は Nexcord-Settings-Kit の言い方");
    assert.equal(themeName("知らない"), "Nexcord");
});

test("たたんだ一覧に出すもの", () => {
    const keys = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
    assert.deepEqual(visibleKeys(keys, false, "b"), ["a", "b", "c", "d", "e", "f"], "最初の 6 個");
    assert.deepEqual(visibleKeys(keys, false, "h"), ["a", "b", "c", "d", "e", "f", "h"], "選んでいるものが後ろなら足す");
    assert.deepEqual(visibleKeys(keys, true, "b"), [...keys], "開いていれば全部");
    assert.deepEqual(visibleKeys(keys, false, "ない"), ["a", "b", "c", "d", "e", "f"]);
});

test("背景の種類", () => {
    const base = { preset: "nexcord", gradient: false, images: ["a.jpg"], activeImage: "" };
    assert.equal(backgroundMode(base), "solid");
    assert.equal(backgroundMode({ ...base, gradient: true }), "gradient");
    assert.equal(backgroundMode({ ...base, activeImage: "a.jpg", gradient: true }), "photo", "写真があれば写真");
    assert.equal(backgroundMode({ ...base, activeImage: "b.jpg" }), "solid", "一覧にない写真は使わない");
    assert.equal(backgroundMode({ ...base, preset: "discord", activeImage: "a.jpg" }), "solid", "Discord 標準では写真を使わない");
});

test("背景の種類を変えるときの設定", () => {
    const theme = { images: ["a.jpg", "b.jpg"], activeImage: "b.jpg" };
    assert.deepEqual(modePatch("solid", theme), { gradient: false, activeImage: "" });
    assert.deepEqual(modePatch("gradient", theme), { gradient: true, activeImage: "" });
    assert.deepEqual(modePatch("photo", theme), { gradient: false, activeImage: "b.jpg" });
    assert.deepEqual(modePatch("photo", { images: ["a.jpg"], activeImage: "" }), { gradient: false, activeImage: "a.jpg" }, "選んでいなければ最初の写真");
    assert.deepEqual(modePatch("photo", { images: [], activeImage: "" }), { gradient: false, activeImage: "" });
});

test("プレビューのグラデーション", () => {
    const down = gradientBands(["#000000", "#ffffff"], 180, 3);
    assert.equal(down.direction, "column");
    assert.deepEqual(down.bands, ["#000000", "#808080", "#ffffff"]);
    assert.deepEqual(gradientBands(["#000000", "#ffffff"], 0, 3).bands, ["#ffffff", "#808080", "#000000"], "上へ");
    const right = gradientBands(["#ff0000", "#0000ff"], 90, 2);
    assert.equal(right.direction, "row");
    assert.deepEqual(right.bands, ["#ff0000", "#0000ff"]);
    assert.deepEqual(gradientBands(["#ff0000", "#0000ff"], 270, 2).bands, ["#0000ff", "#ff0000"], "左へ");
    assert.equal(gradientBands(["#ff0000", "#0000ff"], 135, 2).direction, "column", "斜めは近いほうへ");
    assert.equal(gradientBands(["#ff0000", "#0000ff"], -90, 2).direction, "row", "負の角度");
    const three = gradientBands(["#000000", "#ff0000", "#ffffff"], 180, 5).bands;
    assert.equal(three[0], "#000000");
    assert.equal(three[2], "#ff0000");
    assert.equal(three[4], "#ffffff");
    assert.equal(gradientBands(["ちがう"], 180, 4).bands.length, 4, "色が読めなくても落ちない");
});

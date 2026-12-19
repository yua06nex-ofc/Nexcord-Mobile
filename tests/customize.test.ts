/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// カスタマイズの画面の計算：いまの色・背景の種類・種類を変えるときの設定・プレビューのグラデーション

import assert from "node:assert/strict";
import { test } from "node:test";

import { chatColors, CHAT_KEYS, PRESETS } from "../src/js/theme/colors";
import { backgroundMode, chatLook, DISCORD_COLORS, gradientBands, modePatch, themeColors, themeName, usesPhoto, visibleKeys } from "../src/js/ui/customizeModel";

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

test("写真＋グラデーション：写真・グラデーション・重ねる濃さがそろったとき（Windows 版と同じ）", () => {
    const base = { preset: "sakura", gradient: true, images: ["a.jpg"], activeImage: "a.jpg" };
    assert.equal(backgroundMode({ ...base, gradientOverlay: 45 }), "mix");
    assert.equal(backgroundMode({ ...base, gradientOverlay: 0 }), "photo", "重ねる濃さが 0 なら写真だけ");
    assert.equal(backgroundMode({ ...base, gradient: false, gradientOverlay: 45 }), "photo");
    assert.equal(backgroundMode({ ...base, activeImage: "", gradientOverlay: 45 }), "gradient", "写真がなければグラデーション");
    assert.equal(backgroundMode({ ...base, preset: "discord", gradientOverlay: 45 }), "gradient", "Discord 標準では写真を使わない");
    assert.ok(usesPhoto("mix") && usesPhoto("photo") && !usesPhoto("gradient"));

    assert.deepEqual(modePatch("mix", { images: ["a.jpg"], activeImage: "", gradientOverlay: 0 }), { gradient: true, activeImage: "a.jpg", gradientOverlay: 45 }, "はじめは 45% で重ねる");
    assert.deepEqual(modePatch("mix", { images: ["a.jpg"], activeImage: "a.jpg", gradientOverlay: 30 }), { gradient: true, activeImage: "a.jpg", gradientOverlay: 30 }, "前の濃さを使う");
    assert.deepEqual(modePatch("photo", { images: ["a.jpg"], activeImage: "a.jpg", gradientOverlay: 30 }), { gradient: false, activeImage: "a.jpg" }, "写真だけに戻しても濃さは残す");
});

test("チャットの色：アクセントからメンション・入力欄・リアクションの色を作り、「Discord のまま」なら空", () => {
    const glass = chatColors("#2a1720", "#ff8fb1", "glass");
    const vivid = chatColors("#2a1720", "#ff8fb1", "vivid");
    assert.equal(glass.mention, "rgba(255, 143, 177, 0.13)");
    assert.equal(vivid.mention, "rgba(255, 143, 177, 0.22)", "くっきりは濃く");
    assert.match(vivid.chatInputBorderActive, /^rgba\(255, 143, 177, /, "くっきりの入力中の縁はアクセント");
    assert.match(glass.chatInputBorder, /^rgba\(\d+, \d+, \d+, 0\.26\)$/, "Liquid Glass の縁は白っぽい細い線");
    assert.ok(Number(/([\d.]+)\)$/.exec(glass.chatInput)![1]) < Number(/([\d.]+)\)$/.exec(vivid.chatInput)![1]), "ガラスの地は透ける");
    for (const key of CHAT_KEYS) assert.ok(glass[key], key);
    const off = chatColors("#2a1720", "#ff8fb1", "discord");
    for (const key of CHAT_KEYS) assert.equal(off[key], "", key);

    const look = chatLook({ preset: "sakura", customBase: "", customAccent: "", chatStyle: "glass" });
    assert.equal(look.gutter, PRESETS.sakura.accent, "メンションの線はアクセント");
    assert.equal(chatLook({ preset: "sakura", customBase: "", customAccent: "", chatStyle: "discord" }).gutter, "#f0b232", "Discord のままは黄色");
    assert.equal(chatLook({ preset: "discord", customBase: "", customAccent: "", chatStyle: "vivid" }).gutter, "#f0b232", "Discord 標準のテーマも黄色");
});

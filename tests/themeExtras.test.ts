/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// テーマの追加の設定（背景の画像・フォント・共有コード）と、プラグインの設定の種類

import assert from "node:assert/strict";
import { test } from "node:test";

import { clampSlider, readOption } from "../src/js/api/options";
import { makePalette } from "../src/js/theme/colors";
import { decodeShareCode, encodeShareCode, imageActive, nextImage, readShareCode, replaceableFont, themeShareData, translucent, weightOf } from "../src/js/theme/extras";
import { withFont } from "../src/js/theme/runtime";

test("共有コードは Windows 版と同じ形（NX1. + UTF-8 の base64）", () => {
    const data = { preset: "sakura", font: "", fontPreset: "はちまる" };
    const code = encodeShareCode(data);
    // Windows 版：btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data))))
    assert.equal(code, "NX1." + Buffer.from(JSON.stringify(data), "utf8").toString("base64"));
    assert.deepEqual(decodeShareCode(code), data);
    assert.equal(decodeShareCode("NX1.!!!"), null);
    assert.equal(decodeShareCode("XX1.e30="), null);
});

test("共有コードを読む：正しい値だけ入れ、グラデーションはプリセットに戻す", () => {
    const code = encodeShareCode({
        preset: "ocean", customBase: "#zzzzzz", gradient: true, gradientFrom: "#38c8f0", gradientMid: "", gradientTo: "#a66bff",
        gradientAngle: 90, dim: 45, blur: 999, panelOpacity: 60, radius: "round", font: "Comic Sans", fontSpacing: 4
    });
    const result = readShareCode(code)!;
    assert.equal(result.patch.preset, "ocean");
    assert.equal(result.patch.customBase, undefined, "色でないものは入れない");
    assert.equal(result.patch.gradientPreset, "aurora", "Aurora と同じ色ならプリセットの名前に");
    assert.equal(result.patch.blur, undefined, "範囲の外は入れない");
    assert.equal(result.patch.font, undefined, "iPhone にないフォントは入れない");
    assert.equal(result.patch.radius, "round", "iOS で描けないものも、行き来できるように持つ");
    const custom = readShareCode(encodeShareCode({ gradientFrom: "#111111", gradientMid: "#222222", gradientTo: "#333333" }))!;
    assert.deepEqual(custom.patch.gradientCustom, ["#111111", "#222222", "#333333"]);
});

test("共有コードに書く値は Windows 版の 19 個のキー", () => {
    const data = themeShareData({ preset: "nexcord", gradient: false, gradientAngle: 135 }, ["#38c8f0", "#7c8cff", "#e070ff"]);
    assert.equal(Object.keys(data).length, 19);
    assert.equal(data.gradientMid, "#7c8cff");
    assert.equal(data.gradientTo, "#e070ff");
});

test("背景の画像：使うかどうか、透かし方、次の画像", () => {
    assert.equal(imageActive({ preset: "nexcord", images: ["https://a/1.png"], activeImage: "https://a/1.png" }), true);
    assert.equal(imageActive({ preset: "discord", images: ["https://a/1.png"], activeImage: "https://a/1.png" }), false);
    assert.equal(imageActive({ preset: "nexcord", images: [], activeImage: "https://a/1.png" }), false);
    const p = translucent(makePalette("#0f1530", "#6f86ff"), 70);
    assert.match(p.bg2, /^rgba\(\d+, \d+, \d+, 0\.35\)$/);
    assert.match(p.float, /, 0\.92\)$/, "浮いている部品は濃いまま");
    assert.equal(p.accent, "#6f86ff");
    assert.equal(nextImage(["a", "b", "c"], "c", false), "a");
    assert.equal(nextImage(["a", "b", "c"], "a", true, 0.99), "c");
});

test("フォント：Discord の文字だけを置き換え、太さを引き継ぐ", () => {
    assert.equal(weightOf("ggsans-Semibold"), "600");
    assert.equal(weightOf("ggsans-ExtraBold"), "800");
    assert.equal(replaceableFont("ggsans-Normal"), true);
    assert.equal(replaceableFont("SourceCodePro-Regular"), false);
    const flatten = (style: any) => Array.isArray(style) ? Object.assign({}, ...style) : style;
    const out = withFont({ style: { fontFamily: "ggsans-Bold", fontSize: 20 } }, "Hiragino Maru Gothic ProN", 5, flatten);
    assert.deepEqual(out.style[1], { fontFamily: "Hiragino Maru Gothic ProN", fontWeight: "700", letterSpacing: 1 });
    const code = { style: { fontFamily: "Menlo" } };
    assert.equal(withFont(code, "Futura", 0, flatten), code, "等幅のフォントはそのまま");
});

test("プラグインの設定：目盛りの値は範囲に収め、目盛りだけのときは近い目盛りにする", () => {
    assert.equal(clampSlider({ markers: [0, 50, 100] }, 130), 100);
    assert.equal(clampSlider({ markers: [0, 50, 100], stickToMarkers: true }, 40), 50);
    assert.equal(readOption({ type: "slider", label: "", markers: [0, 10], default: 3 }, "x"), 3);
    assert.equal(readOption({ type: "slider", label: "", markers: [0, 10], default: 3 }, 42), 10);
    assert.equal(readOption({ type: "component", label: "", component: () => null }, 1), undefined);
});

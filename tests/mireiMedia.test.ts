/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 写真を選ぶ・ファイルを共有する（tweak への頼みごと）と、Mirei の画像とファイル

import assert from "node:assert/strict";
import { test } from "node:test";

import { handleNativeResult, requestTweak, tweakSupports } from "../src/js/native/commands";
import { imageUri, isLocalImage, LOCAL_IMAGE_PREFIX } from "../src/js/native/media";
import { extractFiles, fileBase64, safeFileName } from "../src/js/plugins/mireiAI/files";
import { sizedImageUrl } from "../src/js/plugins/mireiAI/images";
import { isThemeImage } from "../src/js/theme/extras";

test("tweak に頼んで、onNativeResult で結果を受け取る", async () => {
    const written: any[] = [];
    const g = globalThis as any;
    g.__turboModuleProxy = (name: string) => name === "SettingsManager" ? { setValues: (v: Record<string, string>) => written.push(JSON.parse(v["nexcord.command"])) } : null;
    g.__NEXCORD_NATIVE__ = { tweakVersion: "0.0.15", commands: ["reload", "pickImage"] };
    try {
        assert.equal(tweakSupports("pickImage"), true);
        assert.equal(tweakSupports("shareFile"), false);
        const waiting = requestTweak("pickImage", { purpose: "background" });
        assert.equal(written.length, 1);
        assert.equal(written[0].action, "pickImage");
        assert.deepEqual(written[0].payload, { purpose: "background" });
        assert.equal(handleNativeResult("違う id", { ok: true }), false);
        assert.equal(handleNativeResult(written[0].id, { ok: true, name: "a.jpg" }), true);
        assert.deepEqual(await waiting, { ok: true, name: "a.jpg" });
        // 古い tweak（できない操作）はすぐ失敗にする
        assert.deepEqual(await requestTweak("shareFile", {}), { ok: false, error: "unsupported" });
    } finally {
        delete g.__turboModuleProxy;
        delete g.__NEXCORD_NATIVE__;
    }
});

test("端末に保存した背景の写真は、名前だけを持ち、表示のときに場所を組み立てる", () => {
    const ref = LOCAL_IMAGE_PREFIX + "0f3c-ab12.jpg";
    assert.equal(isLocalImage(ref), true);
    assert.equal(isLocalImage(LOCAL_IMAGE_PREFIX + "../x.jpg"), false);
    assert.equal(imageUri(ref, "/var/mobile/Containers/Data/Application/ID/Documents/Nexcord"), "file:///var/mobile/Containers/Data/Application/ID/Documents/Nexcord/backgrounds/0f3c-ab12.jpg");
    assert.equal(imageUri(ref, undefined), "");
    assert.equal(imageUri("https://example.com/a.png"), "https://example.com/a.png");
    assert.equal(isThemeImage(ref), true);
    assert.equal(isThemeImage("http://example.com/a.png"), false);
});

test("Mirei のファイル：決まった形だけ取り出し、作れない種類は残す", () => {
    const answer = "作りました。\n```file:メモ.md\n# 見出し\n本文\n```\nどうぞ。\n```file:絵.png\nxxx\n```\n```file:メモ.md\n2 つめ\n```";
    const { text, files } = extractFiles(answer);
    assert.deepEqual(files.map(f => f.name), ["メモ.md", "メモ-2.md"]);
    assert.equal(files[0].content, "# 見出し\n本文");
    assert.match(text, /📄 メモ\.md/);
    assert.match(text, /```file:絵\.png/, "画像のファイルは作らない");
    assert.equal(safeFileName("../../a.csv"), "_.._a.csv");
    assert.equal(safeFileName("report.docx"), null);
    assert.equal(safeFileName("x.svg"), null, "SVG は画像になるので作らない");
    assert.equal(fileBase64({ name: "a.txt", content: "あ" }), Buffer.from("あ", "utf8").toString("base64"));
});

test("チャットの画像は、大きすぎない大きさで取る", () => {
    const url = sizedImageUrl("https://media.discordapp.net/attachments/1/2/a.png?ex=1", 4000, 2000);
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get("width"), "1280");
    assert.equal(parsed.searchParams.get("height"), "640");
    assert.equal(parsed.searchParams.get("ex"), "1");
    assert.equal(new URL(sizedImageUrl("https://media.discordapp.net/a.gif", 10, 10, true)).searchParams.get("format"), "png");
    assert.equal(sizedImageUrl("https://example.com/a.png", 4000, 4000), "https://example.com/a.png");
});

test("Mirei に画像を渡すと、文字と画像を並べて送り、画像の順番で AI を選ぶ", async () => {
    const { buildMessages, useOf } = await import("../src/js/plugins/mireiAI/api");
    const { providerOrderFor } = await import("../src/js/plugins/mireiAI/settings");
    const task = { kind: "ask" as const, question: "", image: { dataUrl: "data:image/jpeg;base64,AAAA", label: "写真" } };
    assert.equal(useOf(task), "vision");
    const messages = buildMessages(task, undefined);
    assert.match(String(messages[0].content), /# 5\. 画像とファイル/);
    const parts = messages[1].content as any[];
    assert.equal(parts[0].type, "text");
    assert.match(parts[0].text, /この画像に何が写っているか/);
    assert.deepEqual(parts[1], { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } });
    assert.equal(providerOrderFor("vision", "auto", "nvidia")[0], "gemini");
});

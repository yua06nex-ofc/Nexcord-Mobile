/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { deeplLanguageToGoogleLanguage, favoriteLanguages, labelFromEnglishName, languageLabel, languageOptions, searchLanguages } from "../src/js/plugins/translate/languages";
import {
    deeplPayload, deeplTranslate, type FetchLike, googleTranslate, googleUrl, isSafeSecret, kagiTranslate, messageContentOf,
    parseDeepl, parseGoogle, splitForUrl
} from "../src/js/plugins/translate/translator";

const respond = (status: number, body: unknown): ReturnType<FetchLike> =>
    Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(typeof body === "string" ? body : JSON.stringify(body)) });

test("translate: 言語の名前は日本語で、ない言語は英語の名前", () => {
    assert.equal(languageLabel("ja"), "日本語");
    assert.equal(languageLabel("zh-CN"), "中国語（簡体字）");
    assert.equal(languageLabel("en-us", "deepl"), "英語（アメリカ）");
    assert.equal(languageLabel("pt_br", "kagi"), "ポルトガル語（ブラジル）");
    assert.equal(languageLabel("auto"), "自動で判定");
    assert.equal(languageLabel("bal", "kagi"), "Baluchi");
    assert.equal(labelFromEnglishName("Japanese"), "日本語");
    assert.equal(deeplLanguageToGoogleLanguage("zh-hans"), "zh-CN");
    assert.equal(deeplLanguageToGoogleLanguage(""), "auto");
});

test("translate: 言語の一覧・検索・よく使う言語", () => {
    assert.equal(languageOptions("google", false).some(o => o.value === "auto"), false);
    assert.equal(languageOptions("deepl", true)[0].value, "");
    assert.deepEqual(searchLanguages(languageOptions("google", false), "韓国").map(o => o.value), ["ko"]);
    assert.deepEqual(searchLanguages(languageOptions("google", false), "korean").map(o => o.value), ["ko"]);
    assert.equal(favoriteLanguages("google", false)[0].value, "ja");
    assert.equal(favoriteLanguages("deepl", true)[0].value, "");
});

test("translate: Google 翻訳のリンクと返事", () => {
    assert.equal(googleUrl("a&b", "", "ja"), "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ja&dt=t&dj=1&source=input&q=a%26b");
    assert.deepEqual(parseGoogle(JSON.stringify({ src: "en", sentences: [{ trans: "こんにちは。" }, { trans: "元気？" }, { translit: "x" }] })), { source: "en", text: "こんにちは。元気？" });
    assert.throws(() => parseGoogle("{}"));
});

test("translate: 長い文は改行のところで分け、つなぎ直せる", () => {
    const text = ["あ".repeat(300), "い".repeat(300), "う".repeat(300)].join("\n");
    const pieces = splitForUrl(text, 3000);
    assert.ok(pieces.length > 1);
    assert.equal(pieces.map(p => p.joiner + p.text).join(""), text);
    assert.ok(pieces.every(p => encodeURIComponent(p.text).length <= 3000));

    const long = "え".repeat(1000) + "。" + "お".repeat(1000);
    const parts = splitForUrl(long, 3000);
    assert.equal(parts.map(p => p.joiner + p.text).join(""), long);
    assert.ok(parts.every(p => encodeURIComponent(p.text).length <= 3000));
    assert.deepEqual(splitForUrl("short"), [{ text: "short", joiner: "" }]);
});

test("translate: Google 翻訳で訳す（分けたときもつなぐ）", async () => {
    const urls: string[] = [];
    const fake: FetchLike = url => {
        urls.push(url);
        return respond(200, { src: "ja", sentences: [{ trans: "Hello" }] });
    };
    const result = await googleTranslate("こんにちは", "auto", "en", fake);
    assert.deepEqual(result, { sourceLanguage: "日本語", text: "Hello" });
    assert.equal(urls.length, 1);
    await assert.rejects(googleTranslate("x", "auto", "en", () => respond(429, "")), /429/);
    await assert.rejects(googleTranslate("x", "auto", "en", () => Promise.reject(new Error("offline"))), /つながりませんでした/);
});

test("translate: DeepL（自動なら source_lang を送らない・上限は Google に任せる）", async () => {
    assert.deepEqual(JSON.parse(deeplPayload("hi", "", "ja")), { text: ["hi"], target_lang: "ja" });
    assert.deepEqual(JSON.parse(deeplPayload("hi", "en-us", "ja")), { text: ["hi"], target_lang: "ja", source_lang: "en" });
    assert.deepEqual(parseDeepl(JSON.stringify({ translations: [{ detected_source_language: "EN", text: "やあ" }] })), { sourceLanguage: "英語", text: "やあ" });

    let seen: any;
    const ok: FetchLike = (url, init) => { seen = { url, init }; return respond(200, { translations: [{ detected_source_language: "EN", text: "やあ" }] }); };
    const result = await deeplTranslate("hi", "", "ja", "key:fx", false, ok);
    assert.equal(result.kind, "ok");
    assert.equal(seen.url, "https://api-free.deepl.com/v2/translate");
    assert.equal(seen.init.headers.Authorization, "DeepL-Auth-Key key:fx");
    assert.deepEqual(await deeplTranslate("hi", "", "ja", "k", true, () => respond(456, "")), { kind: "quota" });
    await assert.rejects(deeplTranslate("hi", "", "ja", "k", false, () => respond(403, "")), /API キー/);
    await assert.rejects(deeplTranslate("hi", "", "ja", "bad\nkey", false, ok), /形が違います/);
});

test("translate: Kagi（クッキーで送る・期限切れを知らせる）", async () => {
    let seen: any;
    const ok: FetchLike = (url, init) => { seen = { url, init }; return respond(200, { translation: "やあ", detected_language: { label: "English" } }); };
    assert.deepEqual(await kagiTranslate("hi", "auto", "ja", "tok", ok), { sourceLanguage: "英語", text: "やあ" });
    assert.equal(seen.init.headers.Cookie, "kagi_session=tok");
    assert.equal(seen.init.credentials, "omit");
    await assert.rejects(kagiTranslate("hi", "auto", "ja", "tok", () => respond(401, "")), /期限/);
    await assert.rejects(kagiTranslate("hi", "auto", "ja", "", ok), /入っていない/);
    assert.equal(isSafeSecret("a\r\nb"), false);
});

test("translate: 訳すメッセージの文（本文・転送元・AutoMod）", () => {
    assert.equal(messageContentOf({ content: "a" }), "a");
    assert.equal(messageContentOf({ content: "", messageSnapshots: [{ message: { content: "b" } }] }), "b");
    assert.equal(messageContentOf({ content: "", embeds: [{ type: "rich" }, { type: "auto_moderation_message", rawDescription: "c" }] }), "c");
    assert.equal(messageContentOf({}), "");
});

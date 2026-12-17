/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { improveMedia } from "../src/js/plugins/fixImagesQuality";
import { improveImageUrl } from "../src/js/plugins/fixImagesQuality/imageUrl";
import { deltaText, latencyData, latencyLabel, snowflakeTimestamp } from "../src/js/plugins/messageLatency/latency";
import { ownClientStatus, platformMarks } from "../src/js/plugins/platformIndicators/platforms";
import { mentionColorPatch, mixOklab, parseHexColor, tintArgb, toHex } from "../src/js/plugins/roleColorEverywhere/colors";
import { isValidTemplate, joinNames, parseCustomNames, parseTemplateItem, pickNames, processNames, splitTemplate } from "../src/js/plugins/showMeYourName/names";

const DEFAULT_TEMPLATE = "{custom, friend, nick} [{display}] (@{user})";
const plain = { streamerMode: false, truncateAll: true, discriminators: true, inGuild: true, friendOnlyInDms: false, customOnlyInDms: false };

test("ShowMeYourName: 書式を分けて読む", () => {
    assert.deepEqual(splitTemplate(DEFAULT_TEMPLATE), ["{custom, friend, nick}", "[{display}]", "(@{user})"]);
    assert.deepEqual(splitTemplate("  {user}   {nick,  display} "), ["{user}", "{nick, display}"]);
    assert.deepEqual(parseTemplateItem("(@{user})"), { prefix: "(@", suffix: ")", names: ["user"] });
    assert.deepEqual(parseTemplateItem("{custom, friend, nick}"), { prefix: "", suffix: "", names: ["custom", "friend", "nick"] });
});

test("ShowMeYourName: 書式の確かめ", () => {
    assert.equal(isValidTemplate(DEFAULT_TEMPLATE), true);
    assert.equal(isValidTemplate("{user}"), true);
    assert.equal(isValidTemplate("「{nick}」"), true);
    assert.equal(isValidTemplate(""), false);
    assert.equal(isValidTemplate("{user} {nick} {display} {friend} {custom}"), false);
    assert.equal(isValidTemplate("abc{user}"), false);
    assert.equal(isValidTemplate("(((({user})"), false);
    assert.equal(isValidTemplate("{name}"), false);
});

test("ShowMeYourName: 名前を集める（配信モード・ボットの識別子・DM だけの名前）", () => {
    const author = { username: "ichiro", globalName: "いちろう", nick: "ニック" };
    assert.deepEqual(processNames(author, "友", "独自", plain), { user: "ichiro", display: "いちろう", nick: "ニック", friend: "友", custom: "独自" });

    const streamer = processNames(author, null, null, { ...plain, streamerMode: true });
    assert.equal(streamer.user, "i...");
    assert.equal(streamer.display, "い...");
    assert.equal(processNames(author, null, null, { ...plain, streamerMode: true, truncateAll: false }).display, "いちろう");

    const bot = processNames({ username: "Bot", globalName: "表示", bot: true, discriminator: "1234" }, null, null, plain);
    assert.equal(bot.user, "Bot#1234");
    assert.equal(bot.display, "Bot");
    assert.equal(processNames({ username: "Hook", bot: true, discriminator: "0000" }, null, null, plain).user, "Hook");

    const dmOnly = processNames(author, "友", "独自", { ...plain, friendOnlyInDms: true, customOnlyInDms: true });
    assert.equal(dmOnly.friend, null);
    assert.equal(dmOnly.custom, null);
    assert.equal(processNames(author, "友", "独自", { ...plain, inGuild: false, friendOnlyInDms: true, customOnlyInDms: true }).custom, "独自");
});

test("ShowMeYourName: 書式どおりに並べ、同じ名前をまとめる", () => {
    const names = { user: "ichiro", display: "いちろう", nick: "ニック", friend: null, custom: null };
    assert.equal(joinNames(pickNames(DEFAULT_TEMPLATE, names, true), " "), "ニック [いちろう] (@ichiro)");
    assert.equal(joinNames(pickNames(DEFAULT_TEMPLATE, { ...names, nick: null }, true), " "), "いちろう (@ichiro)");
    assert.equal(joinNames(pickNames(DEFAULT_TEMPLATE, names, true), " | "), "ニック | [いちろう] | (@ichiro)");

    // 同じ名前しかないときは、後ろのものを消す
    const same = { user: "ichiro", display: "Ichiro", nick: null, friend: null, custom: null };
    assert.equal(joinNames(pickNames("{display} (@{user})", same, true), " "), "Ichiro");
    assert.equal(joinNames(pickNames("{display} (@{user})", same, false), " "), "Ichiro (@ichiro)");
    // ほかに別の名前があるときは、ユーザー名のほうを残す
    assert.equal(joinNames(pickNames("{nick} {display} (@{user})", { ...same, nick: "ニック" }, true), " "), "ニック (@ichiro)");

    // 名前が 1 つもなければユーザー名
    assert.equal(joinNames(pickNames("{custom}", names, true), " "), "ichiro");
});

test("ShowMeYourName: 独自の名前の行を読む", () => {
    assert.deepEqual(parseCustomNames("123456789012345678=あだ名\n  987654321 ： 二人目  \nだめな行\n1=短すぎ"), {
        "123456789012345678": "あだ名",
        "987654321": "二人目"
    });
});

test("RoleColorEverywhere: 色を読む・メンションに付ける色", () => {
    assert.equal(parseHexColor("#ff8000"), 0xff8000);
    assert.equal(parseHexColor("#f80"), 0xff8800);
    assert.equal(parseHexColor("red"), null);
    assert.equal(parseHexColor(undefined), null);
    assert.equal(toHex(0x00ff00), "#00ff00");

    assert.deepEqual(mentionColorPatch({ colorString: "#112233" }, false), { roleColor: 0x112233, color: 0x112233, colorString: "#112233" });
    assert.equal(mentionColorPatch({ colorString: null }, false), null);
    const gradient = mentionColorPatch({ colorString: "#112233", colorStrings: { primaryColor: "#112233", secondaryColor: "#445566" } }, true);
    assert.deepEqual(gradient?.roleColors, { primaryColor: 0x112233, secondaryColor: 0x445566 });
    assert.equal(mentionColorPatch({ colorStrings: { primaryColor: "#112233", secondaryColor: "#445566" } }, false)?.roleColors, undefined);
});

test("RoleColorEverywhere: OKLab で混ぜ、透明度と符号はそのまま", () => {
    assert.equal(mixOklab(0x000000, 0xffffff, 0), 0x000000);
    assert.equal(mixOklab(0x000000, 0xffffff, 100), 0xffffff);
    const mid = mixOklab(0x000000, 0xffffff, 50);
    assert.equal(mid >> 16, mid & 0xff);
    assert.ok((mid & 0xff) > 0x50 && (mid & 0xff) < 0x70);
    assert.equal(mixOklab(0x123456, 0x123456, 30), 0x123456);

    const tinted = tintArgb(0xffdbdee1, 0xff0000, 30);
    assert.equal(tinted >>> 24, 0xff);
    assert.ok(tinted > 0);
    assert.ok(((tinted >> 16) & 0xff) >= 0xdb);
    assert.ok((tinted & 0xff) < 0xe1);
    assert.ok(tintArgb(0xffdbdee1 | 0, 0xff0000, 30) < 0);
    assert.equal(tintArgb(0x80dbdee1, 0xff0000, 0) >>> 0, 0x80dbdee1);
});

test("MessageLatency: ID の時刻と遅れの文字", () => {
    // Discord の説明書にある例
    assert.equal(snowflakeTimestamp("175928847299117063"), 1462015105796);
    assert.equal(snowflakeTimestamp("abc"), null);
    assert.equal(snowflakeTimestamp(123), null);
    assert.equal(deltaText(3000, false), "3秒");
    assert.equal(deltaText(90061001, true), "1日 1時間 1分 1秒 1ミリ秒");
    assert.equal(deltaText(1500, false), "1秒");
    assert.equal(deltaText(0, false), "0秒");
});

test("MessageLatency: 目印を出すかどうか", () => {
    const at = (ms: number) => String(ms * 4194304);
    const options = { latency: 2, detectDiscordKotlin: true, showMillis: false, ignoreSelf: false };
    const base = 1000000;

    const late = latencyData({ id: at(base + 3000), nonce: at(base), isBot: false, isSelf: false }, options);
    assert.deepEqual(late, { delta: "3秒", ahead: false, fill: ["status-warning", "status-warning", "text-muted"], isDiscordKotlin: false });
    assert.equal(latencyLabel(late!), "⏱3秒遅れ");
    assert.equal(latencyData({ id: at(base + 5000), nonce: at(base), isBot: false, isSelf: false }, options)?.fill[0], "status-danger");

    assert.equal(latencyData({ id: at(base + 1000), nonce: at(base), isBot: false, isSelf: false }, options), null);
    assert.equal(latencyData({ id: at(base + 3000), nonce: at(base), isBot: true, isSelf: false }, options), null);
    assert.equal(latencyData({ id: at(base + 3000), nonce: undefined, isBot: false, isSelf: false }, options), null);
    assert.equal(latencyData({ id: at(base + 3000), nonce: at(base), isBot: false, isSelf: true }, { ...options, ignoreSelf: true }), null);
    assert.equal(latencyData({ id: at(base + 3000), nonce: "nonce", isBot: false, isSelf: false }, options), null);

    const ahead = latencyData({ id: at(base), nonce: at(base + 4000), isBot: false, isSelf: false }, options);
    assert.equal(ahead?.ahead, true);
    assert.equal(latencyLabel(ahead!), "⏱時計が4秒進んでいます");

    // 古い Android 版（nonce が 17 日ほど先）
    const kotlin = latencyData({ id: at(base + 1471228928), nonce: at(base + 1471228928 * 2), isBot: false, isSelf: false }, options);
    assert.equal(kotlin?.isDiscordKotlin, true);
    assert.equal(latencyLabel(kotlin!), "⏱古い Android 版かも");
});

test("FixImagesQuality: 画像の URL を作り直す", () => {
    const src = "https://media.discordapp.net/attachments/1/2/a.png?ex=1&is=2&hm=3&width=300&height=200";
    assert.equal(improveImageUrl(src, { width: 1200, height: 800 }, false), "https://media.discordapp.net/attachments/1/2/a.png?ex=1&is=2&hm=3&animated=true");
    assert.equal(improveImageUrl(src, { width: 4000, height: 3000 }, false), "https://media.discordapp.net/attachments/1/2/a.png?ex=1&is=2&hm=3&width=1789&height=1342&animated=true");
    assert.equal(improveImageUrl(src, {}, false), src + "&animated=true");
    assert.equal(improveImageUrl(src, { width: 1200, height: 800 }, true), "https://cdn.discordapp.com/attachments/1/2/a.png?ex=1&is=2&hm=3&animated=true");

    assert.equal(improveImageUrl("https://media.discordapp.net/attachments/1/2/a.mp4?width=1", {}, false), null);
    assert.equal(improveImageUrl("https://media.discordapp.net/attachments/1/2/file?x", { contentType: "video/mp4" }, false), null);
    assert.equal(improveImageUrl("https://media.discordapp.net/attachments/1/2/file?flag", { contentType: "image/png" }, false), "https://media.discordapp.net/attachments/1/2/file?flag&animated=true");
    assert.equal(improveImageUrl("https://example.com/attachments/1/a.png", {}, false), null);
    assert.equal(improveImageUrl("https://media.discordapp.net/external/abc/a.png", {}, false), null);
    assert.equal(improveImageUrl("data:image/png;base64,AAAA", {}, false), null);
    assert.equal(improveImageUrl("https://cdn.discordapp.com/attachments/1/2/a.png?animated=true", {}, false), null);
});

test("FixImagesQuality: 添付と埋め込みの中の URL を写しで書き換える", () => {
    const attachments = [{ url: "https://media.discordapp.net/attachments/1/2/a.gif?width=10&height=10", width: 100, height: 100, filename: "a.gif" }, { url: "https://cdn.discordapp.com/attachments/1/2/b.txt", filename: "b.txt" }];
    const next = improveMedia(attachments, false) as any[];
    assert.notEqual(next, attachments);
    assert.equal(next[0].url, "https://media.discordapp.net/attachments/1/2/a.gif?animated=true");
    assert.equal(next[1], attachments[1]);
    assert.equal(attachments[0].url.includes("width=10"), true);

    const embeds = [{ image: { proxyURL: "https://media.discordapp.net/attachments/1/2/c.jpg", width: 10, height: 10 } }];
    assert.equal((improveMedia(embeds, false) as any)[0].image.proxyURL, "https://media.discordapp.net/attachments/1/2/c.jpg?animated=true");
    assert.equal(improveMedia([{ title: "なし" }], false) instanceof Array, true);
});

test("PlatformIndicators: 端末の印と、自分の端末", () => {
    assert.equal(platformMarks({ web: "online", mobile: "idle", desktop: "dnd" }), "🖥️📱🌐");
    assert.equal(platformMarks({ embedded: "online", vr: "online" }), "🎮🥽");
    assert.equal(platformMarks({ somethingNew: "online", desktop: "online" }), "🖥️");
    assert.equal(platformMarks({ mobile: "offline" }), "");
    assert.equal(platformMarks(undefined), "");

    assert.deepEqual(ownClientStatus({
        a: { status: "online", clientInfo: { client: "mobile" } },
        b: { status: "idle", clientInfo: { client: "mobile" } },
        c: { status: "dnd", clientInfo: { client: "desktop" } },
        d: { status: "online", clientInfo: { client: "unknown" } }
    }), { mobile: "online", desktop: "dnd" });
    assert.deepEqual(ownClientStatus(null), {});
});

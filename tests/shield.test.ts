/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { hostForScan, reasonText, scanText, threatLines, TOKEN_RE } from "../src/js/plugins/nexcordShield/scan";

const reasons = (text: string) => scanText(text).map(t => `${t.host}:${t.reason}`);

test("公式ドメインは警告しない", () => {
    assert.deepEqual(reasons("https://discord.com/channels/1 https://cdn.discordapp.com/a.png https://www.steamcommunity.com/id/x"), []);
});

test("似せたドメインを見つける", () => {
    assert.deepEqual(reasons("https://dlscord.com/login"), ["dlscord.com:lookalike"]);
    assert.deepEqual(reasons("https://discord-nitro-gift.com/x"), ["discord-nitro-gift.com:lookalike"]);
    assert.deepEqual(reasons("https://steamcornmunity.com/trade"), ["steamcornmunity.com:lookalike"]);
});

test("ギフトの文面と怪しいドメインの組み合わせ", () => {
    assert.deepEqual(reasons("無料ニトロ配布中 https://free-claim.xyz/"), ["free-claim.xyz:gift"]);
    assert.deepEqual(reasons("https://claim-zone.xyz/"), []);
});

test("IP アドレスと国際化ドメイン", () => {
    assert.deepEqual(reasons("http://192.168.0.1/x"), ["192.168.0.1:ip"]);
    assert.deepEqual(reasons("http://2130706433/"), ["2130706433:ip"]);
    assert.deepEqual(reasons("https://xn--dscord-8cf.com/"), ["xn--dscord-8cf.com:punycode"]);
    assert.deepEqual(reasons("https://dіscord.com/"), ["dіscord.com:punycode"]);
});

test("ユーザー情報付きの URL でも本当のホストを見る", () => {
    assert.deepEqual(reasons("https://discord.com@dlscord.com/x"), ["dlscord.com:lookalike"]);
});

test("トークンらしき文字列", () => {
    // 本物のトークンに見えてシークレット検出に止められないよう、形だけ同じ文字列を実行時に組み立てる
    const fake = ["M" + "x".repeat(25), "y".repeat(6), "z".repeat(30)].join(".");
    assert.equal(TOKEN_RE.test(fake), true);
    assert.equal(TOKEN_RE.test(`mfa.${"q".repeat(84)}`), true);
    assert.equal(TOKEN_RE.test("こんにちは https://discord.com"), false);
});

test("\\ で区切った URL でも Windows 版と同じく本当のホストを見る", () => {
    assert.deepEqual(reasons("https://dlscord.com\\@discord.com/x"), ["dlscord.com:lookalike"]);
});

test("全角の英数字は半角にそろえてから見る（Windows 版の URL と同じ）", () => {
    assert.deepEqual(reasons("https://ｄｉｓｃｏｒｄ.com/x"), []);
    assert.deepEqual(reasons("https://ｄｌｓｃｏｒｄ.com/x"), ["dlscord.com:lookalike"]);
    assert.equal(hostForScan("https://ＥＸＡＭＰＬＥ．com/"), "example.com");
});

test("警告の文は Windows 版の文言と同じ", () => {
    assert.equal(threatLines([{ host: "1.2.3.4", reason: "ip" }]), "1.2.3.4: ドメインではなく IP アドレスを直接指しています");
    assert.equal(reasonText("gift"), "偽の Nitro ギフトの可能性があります");
});

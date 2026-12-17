/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネル：未読・DM・フォルダー・検索・ピン留め・最近・ホーム画面のメニュー

import assert from "node:assert/strict";
import { test } from "node:test";

import { addRecent, channelKey, colorOf, dmItems, guildGroups, guildKey, normalize, type NavChannel, type NavSource, parseKey, pinnedItems, readKeys, searchItems, shortcutItems, togglePin, unreadItems, unreadSummary } from "../src/js/plugins/nexcordNavigator/data";

const ID = (n: number) => String(100000000000000000n + BigInt(n));

function fakeSource(): NavSource {
    const guilds = [
        { id: ID(1), name: "ゲーム部" },
        { id: ID(2), name: "Nexus 開発" },
        { id: ID(3), name: "ミュートした鯖" }
    ];
    const channels: Record<string, NavChannel[]> = {
        [ID(1)]: [{ id: ID(11), name: "ざつだん", type: 0, guild_id: ID(1) }, { id: ID(12), name: "ボイス", type: 2, guild_id: ID(1) }, { id: ID(13), name: "スレッド", type: 11, guild_id: ID(1) }],
        [ID(2)]: [{ id: ID(21), name: "お知らせ", type: 5, guild_id: ID(2) }, { id: ID(22), name: "カイハツ", type: 0, guild_id: ID(2) }],
        [ID(3)]: [{ id: ID(31), name: "うるさい", type: 0, guild_id: ID(3) }]
    };
    const dms: NavChannel[] = [{ id: ID(41), type: 1, recipients: ["u1"] }, { id: ID(42), type: 3, name: "なかよし", recipients: ["u1", "u2"] }];
    const all = [...Object.values(channels).flat(), ...dms];
    const unread = new Set([ID(11), ID(22), ID(31), ID(41)]);
    const mentions: Record<string, number> = { [ID(22)]: 3, [ID(41)]: 1 };
    return {
        guilds: () => guilds,
        folders: () => [{ id: 7, name: "仕事", color: 0x5865f2, guildIds: [ID(2)] }, { guildIds: [ID(1)] }, { guildIds: [ID(3)] }],
        guild: id => guilds.find(g => g.id === id),
        channelsOf: id => channels[id] ?? [],
        privateChannels: () => dms,
        channel: id => all.find(c => c.id === id),
        unread: id => unread.has(id),
        mentions: id => mentions[id] ?? 0,
        guildUnread: id => (channels[id] ?? []).some(c => unread.has(c.id)),
        guildMentions: () => undefined,
        muted: (guildId, channelId) => guildId === ID(3) || channelId === ID(31),
        dmName: c => c.name ?? "ゆづき",
        dmIcon: () => undefined,
        guildIcon: g => g.id === ID(1) ? "https://cdn.discordapp.com/icons/x/y.png?size=64" : undefined
    };
}

test("未読は、メンションの多い順に並べ、ミュートしたものは出さない", () => {
    const src = fakeSource();
    const items = unreadItems(src);
    assert.deepEqual(items.map(i => i.title), ["カイハツ", "ゆづき", "ざつだん"]);
    assert.equal(items[0].mentions, 3);
    assert.equal(items[0].subtitle, "Nexus 開発");
    assert.equal(items[1].kind, "dm");
    assert.deepEqual(unreadSummary(src), { unread: 3, mentions: 4 });
});

test("DM とグループ DM", () => {
    const items = dmItems(fakeSource());
    assert.deepEqual(items.map(i => [i.title, i.subtitle, i.glyph]), [["ゆづき", "DM", "ゆ"], ["なかよし", "グループ DM", "な"]]);
});

test("サーバーはフォルダーごとに分け、フォルダーにないものは名前のない組にする", () => {
    const groups = guildGroups(fakeSource());
    assert.equal(groups.length, 2);
    assert.equal(groups[0].title, "仕事");
    assert.equal(groups[0].color, "#5865f2");
    assert.deepEqual(groups[0].items.map(i => [i.title, i.mentions, i.unread]), [["Nexus 開発", 3, true]]);
    assert.equal(groups[1].title, undefined);
    assert.deepEqual(groups[1].items.map(i => i.title), ["ゲーム部", "ミュートした鯖"]);
    assert.equal(groups[1].items[0].icon, "https://cdn.discordapp.com/icons/x/y.png?size=64");
    assert.equal(groups[1].items[1].muted, true);
    assert.equal(colorOf(null), undefined);
});

test("名前で探す。カタカナ・ひらがな・全角の違いは気にしない。スレッドは出さない", () => {
    const src = fakeSource();
    assert.deepEqual(searchItems(src, "かいはつ").map(i => i.title), ["カイハツ"]);
    assert.deepEqual(searchItems(src, "ＮＥＸＵＳ").map(i => i.title), ["Nexus 開発"]);
    assert.deepEqual(searchItems(src, "スレッド"), []);
    assert.deepEqual(searchItems(src, "  "), []);
    const voice = searchItems(src, "ぼいす")[0];
    assert.equal(voice.voice, true);
    assert.equal(voice.subtitle, "ゲーム部・ボイス");
    assert.equal(normalize("ア イ"), "あい");
});

test("ピン留めと最近", () => {
    const src = fakeSource();
    let pins: string[] = [];
    pins = togglePin(pins, channelKey(ID(11)));
    pins = togglePin(pins, guildKey(ID(2)));
    assert.deepEqual(pinnedItems(src, pins).map(i => i.title), ["ざつだん", "Nexus 開発"]);
    pins = togglePin(pins, channelKey(ID(11)));
    assert.deepEqual(pins, [guildKey(ID(2))]);
    assert.deepEqual(togglePin(pins, "c:abc"), pins, "おかしな名前は足さない");

    let recent: string[] = [];
    for (const n of [11, 22, 11, 41]) recent = addRecent(recent, channelKey(ID(n)));
    assert.deepEqual(recent.map(k => parseKey(k)!.id), [ID(41), ID(11), ID(22)]);
    assert.equal(addRecent(Array.from({ length: 12 }, (_, i) => channelKey(ID(100 + i))), channelKey(ID(1))).length, 12);
    assert.deepEqual(readKeys(["c:1", channelKey(ID(5)), channelKey(ID(5)), 3]), [channelKey(ID(5))]);
    assert.deepEqual(pinnedItems(src, [channelKey(ID(999))]), [], "消えたチャンネルは出さない");
});

test("ホーム画面のメニュー：整理パネルと、最近のチャンネル・DM を 3 つまで", () => {
    const src = fakeSource();
    const items = shortcutItems(src, [guildKey(ID(1)), channelKey(ID(22)), channelKey(ID(41)), channelKey(ID(11)), channelKey(ID(21))]);
    assert.deepEqual(items.map(i => i.title), ["整理パネル", "#カイハツ", "ゆづき", "#ざつだん"]);
    assert.deepEqual(items[1].userInfo, { channelId: ID(22), guildId: ID(2) });
    assert.deepEqual(items[2].userInfo, { channelId: ID(41) });
    assert.equal(items[2].icon, "bubble.left");
});

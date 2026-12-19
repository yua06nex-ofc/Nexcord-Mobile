/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネル：未読・DM・フォルダ（自動・自分・Discord）・検索・ピン留め・最近・ホーム画面のメニュー

import assert from "node:assert/strict";
import { test } from "node:test";

import { resetSettingsForTesting } from "../src/js/api/settings";
import {
    addRecent, autoFolders, channelItem, channelKey, colorOf, countUsage, discordFolders, dmItems, FOLDER_COLORS, FOLDER_ICONS, folderContents, folderIconLabel, guildGroups, guildKey, mineFolderViews, type NavChannel, newFolder, normalize,
    type NavSource, parseKey, pinnedItems, readFolders, readKeys, readUsage, renameFolder, searchItems, searchSections, shortcutItems, toggleGuild, togglePin, unreadGroups, unreadItems, unreadSummary
} from "../src/js/plugins/nexcordNavigator/data";
import { createFolder, deleteFolder, flushRecents, folders, noteGuildUsage, renameSavedFolder, resetNavigatorStateForTesting, toggleFolderGuild, usage } from "../src/js/plugins/nexcordNavigator/state";
import { hasIcon } from "../src/js/ui/icons";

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

test("未読はサーバーごとにまとめ、メンションのある組・DM を先にする", () => {
    const groups = unreadGroups(fakeSource());
    assert.deepEqual(groups.map(g => g.key), ["dm", `g:${ID(2)}`, `g:${ID(1)}`]);
    assert.equal(groups[0].guild, undefined, "DM の組にはサーバーがない");
    assert.equal(groups[1].guild?.title, "Nexus 開発");
    assert.equal(groups[1].mentions, 3);
    assert.deepEqual(groups[2].items.map(i => i.title), ["ざつだん"]);
    assert.equal(unreadGroups(fakeSource(), 1).length, 1);
});

test("チャンネルには、サーバーの名前と絵を添える（検索や最近で、どこのチャンネルか分かるように）", () => {
    const src = fakeSource();
    const text = channelItem(src, src.channel(ID(11)))!;
    assert.equal(text.parentTitle, "ゲーム部");
    assert.equal(text.parentIcon, "https://cdn.discordapp.com/icons/x/y.png?size=64");
    const voice = channelItem(src, src.channel(ID(12)))!;
    assert.equal(voice.glyph, "🔊");
    assert.equal(voice.voice, true);
});

test("検索の結果は、サーバー・チャンネル・DM に分ける（カタカナとひらがなは同じに見る）", () => {
    const src = fakeSource();
    const sections = searchSections(src, "か");
    assert.deepEqual(sections.map(s => s.title), ["チャンネル", "DM"]);
    assert.deepEqual(sections[0].items.map(i => i.title), ["カイハツ"]);
    assert.deepEqual(sections[1].items.map(i => i.title), ["なかよし"]);
    assert.deepEqual(searchSections(src, "ゲーム").map(s => s.title), ["サーバー"]);
    assert.deepEqual(searchSections(src, "   "), []);
});

test("自動のフォルダ：メンション・未読・よく使う・ミュート中。中身のないものは出さない", () => {
    const src = fakeSource();
    const folders = autoFolders(src, { [ID(1)]: 5, [ID(2)]: 2, "100000000000000999": 9 });
    assert.deepEqual(folders.map(f => f.id), ["auto-mentions", "auto-unread", "auto-frequent", "auto-muted"]);
    assert.deepEqual(folders[0].guildIds, [ID(2)]);
    assert.deepEqual(folders[1].guildIds, [ID(1), ID(2)], "ミュートしたサーバーは未読に入れない");
    assert.deepEqual(folders[2].guildIds, [ID(1), ID(2)], "抜けたサーバーは数えない・多い順");
    assert.deepEqual(folders[3].guildIds, [ID(3)]);
    assert.ok(folders.every(f => f.kind === "auto" && /^#[0-9a-f]{6}$/.test(f.color) && f.hint));
    assert.ok(!autoFolders(src).some(f => f.id === "auto-frequent"), "まだ何も開いていなければ「よく使う」は出さない");

    const withVoice = autoFolders({ ...src, voiceUsers: id => id === ID(1) ? 2 : 0 });
    assert.deepEqual(withVoice.find(f => f.id === "auto-voice")?.guildIds, [ID(1)]);
    assert.ok(!autoFolders({ ...src, voiceUsers: () => 0 }).some(f => f.id === "auto-voice"));
});

test("Discord のフォルダは、名前か 2 つ以上のサーバーがあるものだけ出す", () => {
    const folders = discordFolders(fakeSource());
    assert.equal(folders.length, 1);
    assert.equal(folders[0].id, "discord-7");
    assert.equal(folders[0].name, "仕事");
    assert.equal(folders[0].color, colorOf(0x5865f2));
    assert.deepEqual(folders[0].guildIds, [ID(2)]);
});

test("フォルダの中身は、開かずに分かる（サーバーの絵・未読・メンション）", () => {
    const src = fakeSource();
    const [mine] = mineFolderViews([{ id: "f-a", name: "あそび", color: "#66bb6a", icon: "folderGame", guildIds: [ID(1), ID(3), ID(2), "100000000000000999"] }]);
    const contents = folderContents(src, mine);
    assert.deepEqual(contents.items.map(i => i.title), ["ゲーム部", "ミュートした鯖", "Nexus 開発"], "抜けたサーバーは出さない");
    assert.equal(contents.unread, 2, "ミュートしたサーバーは未読に数えない");
    assert.equal(contents.mentions, 3);
});

test("自分のフォルダ：保存された値を読む・作る・入れる/出す・名前を変える", () => {
    const read = readFolders([
        { id: "f-1", name: "  ゲーム  ", color: "#ABCDEF", emoji: "🎮", guildIds: [ID(1), ID(1), "x"] },
        { id: "f-1", name: "同じ id" },
        { id: "BAD ID", name: "だめ" },
        null,
        { id: "f-2", name: "", color: "red", emoji: "とても長い絵文字のかわり" },
        { id: "f-3", name: "新しい形", icon: "folderSakura" },
        { id: "f-4", name: "知らない名前", icon: "<script>" }
    ]);
    assert.deepEqual(read, [
        { id: "f-1", name: "ゲーム", color: "#abcdef", icon: "folderGame", guildIds: [ID(1)] },
        { id: "f-2", name: "フォルダ", color: FOLDER_COLORS[0], icon: "folderFolder", guildIds: [] },
        { id: "f-3", name: "新しい形", color: FOLDER_COLORS[0], icon: "folderSakura", guildIds: [] },
        { id: "f-4", name: "知らない名前", color: FOLDER_COLORS[0], icon: "folderFolder", guildIds: [] }
    ], "前の絵文字は近いアイコンに移し、知らない名前は既定のアイコンにする");
    assert.deepEqual(readFolders("壊れた値"), []);
    assert.equal(readFolders(Array.from({ length: 40 }, (_, i) => ({ id: `f-${i}` }))).length, 24);

    const made = newFolder([{ ...read[0], name: "フォルダ 2" }], 36 ** 3);
    assert.equal(made.id, "f-1000");
    assert.equal(made.name, "フォルダ 3", "名前が重ならないようにする");
    assert.deepEqual(made.guildIds, []);

    let result = toggleGuild(made, ID(1));
    assert.equal(result.added, true);
    result = toggleGuild(result.folder, ID(2));
    assert.deepEqual(result.folder.guildIds, [ID(1), ID(2)]);
    result = toggleGuild(result.folder, ID(1));
    assert.equal(result.added, false);
    assert.deepEqual(result.folder.guildIds, [ID(2)]);

    assert.equal(renameFolder(made, "  音楽  ").name, "音楽");
    assert.equal(renameFolder(made, "   ").name, "フォルダ 3", "空の名前にはしない");
    assert.equal(renameFolder(made, "あ".repeat(40)).name.length, 24);
});

test("サーバーを開いた回数を数える（多すぎたら少ないほうから消す）", () => {
    let counts = countUsage({}, ID(1));
    counts = countUsage(counts, ID(1));
    counts = countUsage(counts, ID(2));
    assert.deepEqual(counts, { [ID(1)]: 2, [ID(2)]: 1 });
    assert.deepEqual(countUsage(counts, "abc"), counts, "おかしな id は数えない");
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [ID(200 + i), i + 2]));
    const trimmed = countUsage(many, ID(1));
    assert.equal(Object.keys(trimmed).length, 60);
    assert.ok(!(ID(1) in trimmed), "いちばん少ないものを消す");
    assert.deepEqual(readUsage({ [ID(1)]: 3, bad: 2, [ID(2)]: -1, [ID(3)]: "4" }), { [ID(1)]: 3 });
    assert.deepEqual(readUsage([1, 2]), {});
});

test("自分のフォルダと開いた回数を設定に保存する", () => {
    resetSettingsForTesting();
    resetNavigatorStateForTesting();
    const folder = createFolder([ID(1), ID(1)]);
    assert.deepEqual(folder.guildIds, [ID(1)]);
    assert.equal(folders().length, 1);
    assert.equal(toggleFolderGuild(folder.id, ID(2)), true);
    assert.equal(toggleFolderGuild(folder.id, ID(1)), false);
    assert.deepEqual(folders()[0].guildIds, [ID(2)]);
    assert.equal(toggleFolderGuild("f-none", ID(1)), undefined, "ないフォルダには何もしない");
    renameSavedFolder(folder.id, "仕事");
    assert.equal(folders()[0].name, "仕事");
    deleteFolder(folder.id);
    assert.deepEqual(folders(), []);

    noteGuildUsage(ID(1));
    noteGuildUsage(ID(1));
    assert.deepEqual(usage(), { [ID(1)]: 2 });
    flushRecents();
    resetNavigatorStateForTesting();
    assert.deepEqual(usage(), { [ID(1)]: 2 }, "保存したものを読み直せる");
    resetNavigatorStateForTesting();
    resetSettingsForTesting();
});

test("フォルダのアイコンは、どれも Nexcord のアイコンにある（絵文字は使わない）", () => {
    for (const [icon, label] of FOLDER_ICONS) {
        assert.ok(hasIcon(icon), icon);
        assert.equal(folderIconLabel(icon), label);
    }
    assert.equal(FOLDER_ICONS.length, 17);
    const src = fakeSource();
    for (const folder of [...autoFolders(src, { [ID(1)]: 3 }), ...discordFolders(src)]) {
        assert.ok(hasIcon(folder.icon), `${folder.name} の ${folder.icon}`);
        assert.ok(!/\p{Extended_Pictographic}/u.test(folder.icon), folder.name);
    }
});

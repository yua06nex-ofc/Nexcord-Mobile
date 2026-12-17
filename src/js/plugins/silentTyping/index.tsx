/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/silentTyping（Vencord, GPL-3.0-or-later）の移植。
 * 自分の「入力中…」を相手に送らない。設定（全体の入り切り・デフォルトの非表示・有効／無効な場所・
 * ボイスチャンネル・送ったあとの秒数）と判定の規則は Windows 版と同じ（logic.ts）。
 * 入力欄のボタン・右クリックメニュー・/silent-typing は iOS 版にはないので、
 * 設定のいちばん上に「いま開いているチャンネル」で切り替えるボタンを置いた。
 * 他の人の入力中を隠す 3 つの設定は、Windows 版のように画面を書き換えられないので、
 * Discord の入力中の記録（TypingStore）の読み出しを差し替えて行う。
 */

import { definePluginSettings } from "../../api/options";
import { instead } from "../../api/patcher";
import { definePlugin } from "../../api/plugins";
import { getSettings, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { implicitReason, inList, isExplicitlyDisallowed, locationOf, parseList, shouldHideTyping, toggleLocation, toMillis, type TypingContext, type TypingSettings } from "./logic";

const NAME = "SilentTyping";
const saved = () => getSettings().plugins[NAME] ?? {};

/** 前の版の書き方（指定した場所だけ入力中を出す）。残しておく */
export function isAllowed(channelId: string, allowed: string, guildOf?: (id: string) => string | undefined) {
    const ids = parseList(allowed);
    if (!ids.length) return false;
    return inList(ids, channelId, guildOf?.(channelId));
}

const settings = definePluginSettings({
    quickToggle: {
        type: "component",
        label: "いまのチャンネルで切り替え",
        component: QuickToggle
    },
    enabledGlobally: {
        type: "boolean",
        label: "自分の入力中を隠す",
        description: "自分の入力インジケーターの機能をグローバルに切り替えます。",
        default: true
    },
    hideChatBoxTypingIndicators: {
        type: "boolean",
        label: "入力欄の上の入力中を隠す",
        description: "他のユーザーの入力インジケーターをチャット バーの上から非表示にします。",
        default: false
    },
    hideMembersListTypingIndicators: {
        type: "boolean",
        label: "メンバー一覧の入力中を隠す",
        description: "他のユーザーの入力インジケーターをメンバー リストから非表示にします。",
        default: false
    },
    hideDmListTypingIndicators: {
        type: "boolean",
        label: "DM 一覧の入力中を隠す",
        description: "DM一覧の会話で入力中の表示を隠します。",
        default: false
    },
    defaultHidden: {
        type: "boolean",
        label: "デフォルトの非表示",
        description: "有効にすると、プラグインは、以下の「無効な場所」にリストされていない DM/チャネル/ギルドで他のユーザーから入力を隠します。無効にすると、プラグインは、以下の「有効な場所」にリストされていない DM/チャンネル/ギルドの入力内容を他の人に表示します。",
        default: true
    },
    alwaysEnableInActiveVoiceChat: {
        type: "boolean",
        label: "接続中のボイスチャンネルでは出す",
        description: "接続中のボイスチャンネルで入力しているときは、常に入力中の表示を許可します。",
        default: false
    },
    temporaryEnableThresholdServers: {
        type: "number",
        label: "サーバーで送ったあとに出す秒数",
        description: "サーバーのチャンネルでメッセージを送ったあと、この秒数のあいだ入力中の表示を一時的に許可します。すでにそのチャンネルで入力中が表示されている場合は効果がありません。",
        default: 0,
        min: 0,
        placeholder: "0"
    },
    temporaryEnableThresholdDirectMessages: {
        type: "number",
        label: "DM で送ったあとに出す秒数",
        description: "DMやグループDMでメッセージを送ったあと、この秒数のあいだ入力中の表示を一時的に許可します。すでにそのチャンネルで入力中が表示されている場合は効果がありません。",
        default: 0,
        min: 0,
        placeholder: "0"
    },
    enabledLocations: {
        type: "string",
        label: "有効な場所",
        description: "これらの ID の機能を有効にします。 DM ID、チャネル ID、ギルド ID のカンマ区切りリストを受け入れます。 「デフォルトの非表示」が無効になっている場合にのみ使用されます。",
        default: "",
        placeholder: "例: 123456789012345678, 234567890123456789",
        disabled: () => saved().defaultHidden !== false
    },
    disabledLocations: {
        type: "string",
        label: "無効な場所",
        description: "これらの ID の機能を無効にします。 DM ID、チャネル ID、ギルド ID のカンマ区切りリストを受け入れます。 「デフォルトの非表示」が有効な場合にのみ使用されます。",
        default: "",
        placeholder: "例: 123456789012345678, 234567890123456789",
        disabled: () => saved().defaultHidden === false
    }
});

/** 診断に出す様子 */
export const silentTypingState = { status: "止まっている", typing: "未発見", typingStore: "未発見", hidden: 0, shown: 0 };

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;

function current(): TypingSettings {
    const s = settings.store;
    return {
        enabledGlobally: s.enabledGlobally,
        defaultHidden: s.defaultHidden,
        enabledLocations: s.enabledLocations,
        disabledLocations: s.disabledLocations,
        alwaysEnableInActiveVoiceChat: s.alwaysEnableInActiveVoiceChat,
        temporaryEnableThresholdServers: s.temporaryEnableThresholdServers,
        temporaryEnableThresholdDirectMessages: s.temporaryEnableThresholdDirectMessages
    };
}

function call<T>(fn: () => T): T | undefined {
    try { return fn(); } catch { return undefined; }
}

/** Discord の記録から、判定に使う様子を集める（見つからないものは空にする） */
function contextFor(channelId: string, s: TypingSettings): TypingContext {
    const channel = call(() => store("ChannelStore")?.getChannel?.(channelId));
    const guildId: string | undefined = channel?.guild_id ?? undefined;
    const voiceChannelId = s.alwaysEnableInActiveVoiceChat ? call(() => store("SelectedChannelStore")?.getVoiceChannelId?.()) : undefined;
    const seconds = guildId ? s.temporaryEnableThresholdServers : s.temporaryEnableThresholdDirectMessages;
    const lastOwnMessageAt = seconds > 0 ? call(() => toMillis(store("MessageStore")?.getLastEditableMessage?.(channelId)?.timestamp)) : undefined;
    return { channelId, guildId, channelFound: !!channel, voiceChannelId, lastOwnMessageAt, now: Date.now() };
}

/** この場所で自分の入力中を送らないか。調べられないときは送る（Discord の動きを変えない） */
export function shouldHideIn(channelId: string) {
    try {
        const s = current();
        return shouldHideTyping(s, contextFor(channelId, s));
    } catch {
        return false;
    }
}

const EMPTY = Object.freeze({});

/** 他の人の入力中を、この場所では見せないか（TypingStore の読み出しで使う） */
function hideOthersIn(channelId: unknown) {
    const s = settings.store;
    if (!s.hideChatBoxTypingIndicators && !s.hideDmListTypingIndicators) return false;
    if (typeof channelId !== "string") return false;
    const selected = call(() => store("SelectedChannelStore")?.getChannelId?.());
    if (channelId === selected) return s.hideChatBoxTypingIndicators;
    if (!s.hideDmListTypingIndicators) return false;
    const channel = call(() => store("ChannelStore")?.getChannel?.(channelId));
    return !!channel && !channel.guild_id;
}

/** 前の版の設定（allowedLocations：指定した場所だけ入力中を出す）を「無効な場所」へ移す */
function migrateOldSettings() {
    const old = saved().allowedLocations;
    if (typeof old !== "string") return;
    updateSettings(s => {
        const next = { ...s.plugins[NAME] };
        if (old.trim() && typeof next.disabledLocations !== "string") next.disabledLocations = old;
        delete next.allowedLocations;
        s.plugins[NAME] = next;
    });
}

/** いま開いている（最後に開いた）チャンネル */
function currentChannel() {
    const id = call(() => store("SelectedChannelStore")?.getChannelId?.());
    if (typeof id !== "string") return undefined;
    const channel = call(() => store("ChannelStore")?.getChannel?.(id));
    if (!channel) return undefined;
    const guildId: string | undefined = channel.guild_id ?? undefined;
    const guildName: string | undefined = guildId ? call(() => store("GuildStore")?.getGuild?.(guildId)?.name) : undefined;
    const recipients = call(() => channel.rawRecipients?.map?.((u: any) => u.global_name || u.globalName || u.username).filter(Boolean).join(", "));
    const name = channel.name ? (guildId ? `#${channel.name}` : channel.name) : recipients || "DM";
    return { id, guildId, name, guildName };
}

function describeChannel(channel: { id: string; guildId?: string; }) {
    const s = current();
    if (!s.enabledGlobally) return "入力中を相手に出しています（全体の設定がオフ）";
    const reason = implicitReason(s, contextFor(channel.id, s));
    if (reason === 1) return "接続中のボイスチャンネルなので、入力中を出しています";
    if (reason === 2) return "さっき送ったので、しばらく入力中を出しています";
    const place = { guild: "サーバー", channel: "チャンネル", global: "全体" }[locationOf(s, channel.id, channel.guildId)];
    return isExplicitlyDisallowed(s, channel.id, channel.guildId) ? `入力中を隠しています（${place}の設定）` : `入力中を出しています（${place}の設定）`;
}

function QuickToggle() {
    const React = getReact();
    const { View, Text, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    const [notice, setNotice] = React.useState("");
    const channel = currentChannel();

    const toggle = (id: string, what: string) => {
        const { key, value } = toggleLocation(current(), id);
        settings.store[key] = value;
        setNotice(`「${key === "disabledLocations" ? "無効な場所" : "有効な場所"}」に${what}を${parseList(value).includes(id) ? "足しました" : "外しました"}。下の欄は、この画面を開き直すと新しい値になります。`);
        rerender();
    };
    const button = (label: string, onPress: () => void, disabled = false) => h(Pressable, { onPress: disabled ? undefined : onPress, disabled, style: { marginTop: 8, opacity: disabled ? 0.4 : 1 } },
        <View style={{ borderRadius: 10, paddingVertical: 9, alignItems: "center", borderWidth: 1, borderColor: COLORS.accent }}>
            <Text style={{ color: COLORS.accent, fontSize: 14, fontWeight: "700" }}>{label}</Text>
        </View>);

    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>いまのチャンネル</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>
                Windows 版の入力欄のボタンの代わりです。最後に開いたチャンネルで、入力中を出すかどうかを切り替えます。
            </Text>
            {channel ? (
                <View style={{ marginTop: 8 }}>
                    <Text style={{ color: COLORS.text, fontSize: 14 }}>{channel.guildName ? `${channel.guildName} ${channel.name}` : channel.name}</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 2 }}>{describeChannel(channel)}</Text>
                </View>
            ) : <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 8 }}>チャンネルを開いてから、もう一度この画面を開いてください。</Text>}
            {button("グローバルな入力の切り替え", () => {
                settings.store.enabledGlobally = !settings.store.enabledGlobally;
                setNotice(settings.store.enabledGlobally ? "入力中を隠す機能をオンにしました。" : "入力中を隠す機能をオフにしました。");
                rerender();
            })}
            {button("チャンネルでの入力の切り替え", () => channel && toggle(channel.id, "このチャンネル"), !channel)}
            {button("ギルドでの入力の切り替え", () => channel?.guildId && toggle(channel.guildId, "このサーバー"), !channel?.guildId)}
            {notice ? <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 8 }}>{notice}</Text> : null}
        </View>
    );
}

let active = false;
const waits: (() => void)[] = [];
const unpatches: (() => void)[] = [];

function channelIdOf(value: unknown) {
    if (typeof value === "string") return value;
    const id = (value as { id?: unknown; } | null)?.id;
    return typeof id === "string" ? id : undefined;
}

export default definePlugin({
    name: NAME,
    description: "入力中であることを隠します",
    note: "Windows 版の入力欄のボタン・右クリックメニュー・/silent-typing はありません。代わりに、設定のいちばん上で、最後に開いたチャンネルやサーバーごとに切り替えられます。他の人の入力中を隠す 3 つの設定は、Discord の入力中の記録を見えなくする方法で行うため、どの画面に効くかは Discord の版によって違うことがあります",
    settings,
    start() {
        active = true;
        silentTypingState.status = "Discord の部品を待っています";
        try { migrateOldSettings(); } catch (err) { log("warn", "SilentTyping: 前の版の設定を移せませんでした", err); }

        waits.push(waitFor(byProps("startTyping", "stopTyping"), typing => {
            if (!active) return;
            try {
                unpatches.push(instead(typing, "startTyping", (args, original) => {
                    const channelId = channelIdOf(args[0]);
                    if (channelId && shouldHideIn(channelId)) {
                        silentTypingState.hidden++;
                        return undefined;
                    }
                    silentTypingState.shown++;
                    return original(...args);
                }));
                silentTypingState.typing = "組み込み済み";
                silentTypingState.status = "動いている";
            } catch (err) {
                silentTypingState.typing = "組み込めず";
                log("error", "SilentTyping: 入力中の送信に組み込めませんでした", err);
            }
        }));

        waits.push(waitFor(byStoreName("TypingStore"), typingStore => {
            if (!active) return;
            try {
                if (typeof typingStore.getTypingUsers === "function") {
                    unpatches.push(instead(typingStore, "getTypingUsers", (args, original) => hideOthersIn(args[0]) ? EMPTY : original(...args)));
                }
                if (typeof typingStore.isTyping === "function") {
                    unpatches.push(instead(typingStore, "isTyping", (args, original) => settings.store.hideMembersListTypingIndicators ? false : original(...args)));
                }
                silentTypingState.typingStore = "組み込み済み";
            } catch (err) {
                silentTypingState.typingStore = "組み込めず";
                log("warn", "SilentTyping: 入力中の記録に組み込めませんでした", err);
            }
        }));
    },
    stop() {
        active = false;
        waits.splice(0).forEach(off => off());
        unpatches.splice(0).forEach(off => { try { off(); } catch { } });
        silentTypingState.status = "止まっている";
        silentTypingState.typing = "未発見";
        silentTypingState.typingStore = "未発見";
    }
});

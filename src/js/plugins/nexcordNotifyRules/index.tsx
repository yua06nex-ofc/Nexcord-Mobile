/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordNotifyRules の移植。
 * キーワード・特定の人・特定のサーバーやチャンネルで、自分だけの通知を作る。おやすみ時間も選べる。
 * Windows 版はパソコンの通知を出すが、iOS 版は Discord を開いている間だけ、画面の上の帯で知らせる
 * （iPhone の通知は Discord のサーバーから届くので、JS からは足せない）。
 * ルールの保存の形（ruleList）は Windows 版と同じ。ルールの数（50 まで）と欄の長さの上限も Windows 版と同じ。
 * 「見ているチャンネルは通知しない」は、Windows 版がウィンドウを見ているかも確かめるのに合わせて、
 * Discord が前に出ているとき（AppState が active）だけ見ているチャンネルを除く。
 */

import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { getSettings, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { avatarUrl, displayName, FIELD_MAX, MAX_RULES, NAME_MAX, notificationBody, notificationTitle } from "./format";
import { findRule, isQuietAt, type Rule, TIME_RE } from "./rules";

const NAME = "NexcordNotifyRules";
const isTime = (value: string) => TIME_RE.test(value) || "23:00 のように 24 時間表記で入力してください。";

export function getRules(): Rule[] {
    const list = getSettings().plugins[NAME]?.ruleList;
    return Array.isArray(list) ? list.filter((r): r is Rule => !!r && typeof r === "object" && typeof (r as Rule).id === "string") : [];
}

function setRules(rules: Rule[]) {
    updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], ruleList: rules }; });
}

function newRule(): Rule {
    return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: "", enabled: true, keywords: "", users: "", places: "", priority: false };
}

function Field(props: { label: string; value: string; placeholder: string; maxLength: number; onChange: (value: string) => void; }) {
    const React = getReact();
    const { View, Text, TextInput } = getReactNative();
    const [text, setText] = React.useState(props.value);
    const latest = React.useRef(props.onChange);
    latest.current = props.onChange;
    const timer = React.useRef<unknown>(null);
    const pending = React.useRef<string | null>(null);
    const flush = () => {
        if (pending.current === null) return;
        clearTimeout(timer.current as number);
        latest.current(pending.current);
        pending.current = null;
    };
    React.useEffect(() => () => flush(), []);
    return (
        <View style={{ marginTop: 8 }}>
            <Text style={{ color: COLORS.muted, fontSize: 12 }}>{props.label}</Text>
            {TextInput ? <TextInput
                value={text}
                onChangeText={(next: string) => {
                    setText(next);
                    pending.current = next;
                    clearTimeout(timer.current as number);
                    timer.current = setTimeout(flush, 500);
                }}
                onEndEditing={flush}
                maxLength={props.maxLength}
                placeholder={props.placeholder}
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
                style={{ color: COLORS.text, fontSize: 14, marginTop: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border }}
            /> : null}
        </View>
    );
}

/** ルールの一覧と編集（Windows 版の RulesEditor） */
function RulesEditor() {
    const React = getReact();
    const { View, Text, Switch, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    const rules = getRules();
    const change = (id: string, patch: Partial<Rule>) => {
        setRules(getRules().map(rule => rule.id === id ? { ...rule, ...patch } : rule));
        rerender();
    };
    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>通知ルール</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>
                キーワード、特定の人、特定のサーバーやチャンネルを組み合わせて、自分だけの通知を作れます。条件を複数入れると、すべてに当てはまるメッセージだけ通知します。項目はカンマで区切ります。ID は Discord の「開発者モード」をオンにして、長押しのメニューからコピーできます。
            </Text>
            {rules.length ? null : <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 10 }}>まだルールがありません。</Text>}
            {rules.map(rule => h(View, { key: rule.id, style: { marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border } },
                <Field label="ルール名" value={rule.name} placeholder="例: リリース情報" maxLength={NAME_MAX} onChange={v => change(rule.id, { name: v })} />,
                <Field label="キーワード" value={rule.keywords} placeholder="例: Nexcord, リリース, 締め切り" maxLength={FIELD_MAX} onChange={v => change(rule.id, { keywords: v })} />,
                <Field label="送信者のユーザー ID" value={rule.users} placeholder="空欄なら条件にしない" maxLength={FIELD_MAX} onChange={v => change(rule.id, { users: v })} />,
                <Field label="サーバー ID またはチャンネル ID" value={rule.places} placeholder="空欄なら条件にしない" maxLength={FIELD_MAX} onChange={v => change(rule.id, { places: v })} />,
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: 10 }}>
                    <Text style={{ flex: 1, color: COLORS.text, fontSize: 15 }}>このルールを使う</Text>
                    <Switch value={rule.enabled} onValueChange={(v: boolean) => change(rule.id, { enabled: v })} trackColor={{ true: COLORS.accent }} />
                </View>,
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: 10 }}>
                    <View style={{ flex: 1 }}>
                        <Text style={{ color: COLORS.text, fontSize: 15 }}>優先</Text>
                        <Text style={{ color: COLORS.muted, fontSize: 12 }}>おやすみ時間中でも通知します。</Text>
                    </View>
                    <Switch value={rule.priority} onValueChange={(v: boolean) => change(rule.id, { priority: v })} trackColor={{ true: COLORS.accent }} />
                </View>,
                h(Pressable, { onPress: () => { setRules(getRules().filter(r => r.id !== rule.id)); rerender(); }, hitSlop: 6 },
                    <Text style={{ color: COLORS.danger, fontSize: 14, marginTop: 10 }}>削除</Text>)
            ))}
            {h(Pressable, {
                onPress: () => {
                    if (getRules().length >= MAX_RULES) return;
                    setRules([...getRules(), newRule()]);
                    rerender();
                },
                disabled: rules.length >= MAX_RULES,
                style: { marginTop: 12, opacity: rules.length >= MAX_RULES ? 0.5 : 1 }
            },
                <View style={{ borderRadius: 10, paddingVertical: 10, alignItems: "center", backgroundColor: COLORS.accent }}>
                    <Text style={{ color: "#ffffff", fontSize: 15, fontWeight: "700" }}>ルールを追加</Text>
                </View>)}
            {rules.length >= MAX_RULES ? <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 6 }}>ルールは {MAX_RULES} 個までです。</Text> : null}
        </View>
    );
}

const settings = definePluginSettings({
    rules: { type: "component", label: "通知ルール", component: RulesEditor },
    skipFocused: { type: "boolean", label: "見ているチャンネルは除く", description: "見ているチャンネルのメッセージは通知しない。", default: true },
    quietHours: { type: "boolean", label: "おやすみ時間", description: "おやすみ時間中は通知を控える（優先ルールは除く）。", default: false },
    quietStart: { type: "string", label: "おやすみ時間の始まり", description: "おやすみ時間の開始（23:00 のような 24 時間表記）。", default: "23:00", placeholder: "23:00", isValid: isTime, disabled: () => getSettings().plugins[NAME]?.quietHours !== true },
    quietEnd: { type: "string", label: "おやすみ時間の終わり", description: "おやすみ時間の終了（07:00 のような 24 時間表記）。", default: "07:00", placeholder: "07:00", isValid: isTime, disabled: () => getSettings().plugins[NAME]?.quietHours !== true }
});

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;

/** アバターの画像（Discord の IconUtils があればそれを使う。Windows 版と同じ大きさ） */
function avatarOf(author: any) {
    try {
        const user = store("UserStore")?.getUser?.(author?.id) ?? author;
        const url = find(byProps("getUserAvatarURL", "getDefaultAvatarURL"))?.getUserAvatarURL?.(user, false, 128);
        if (typeof url === "string" && /^https?:\/\//.test(url)) return url;
    } catch { }
    return avatarUrl(author);
}

/** Discord が前に出ているか（分からなければ出ているとみなす） */
function appActive() {
    try {
        const state = find(byProps("addEventListener", "currentState"))?.currentState;
        return typeof state !== "string" || state === "active";
    } catch {
        return true;
    }
}

/** メッセージの場所へ移る（Discord の版によっては動かない） */
function openMessage(guildId: string | undefined, channelId: string, messageId: string) {
    const router = find(byProps("transitionTo"));
    if (typeof router?.transitionTo === "function") {
        try { return router.transitionTo(`/channels/${guildId ?? "@me"}/${channelId}/${messageId}`); } catch { }
    }
    const actions = find(byProps("selectChannel"));
    try { actions?.selectChannel?.({ guildId: guildId ?? null, channelId, messageId }); } catch { }
}

/** 診断に出す様子（diagnostics.ts が読む） */
export const notifyState = { status: "止まっている", shown: 0, lastError: "" };

function onMessage(payload: any) {
    try {
        handleMessage(payload);
    } catch (err) {
        // Discord の出来事の処理の中なので、例外を外へ出さない
        notifyState.lastError = String((err as Error)?.message ?? err);
        log("warn", "通知ルール: メッセージの処理でエラーが出ました", err);
    }
}

function handleMessage(payload: any) {
    const message = payload?.message;
    const channelId: string | undefined = payload?.channelId ?? message?.channel_id;
    if (!message || !channelId || payload.optimistic) return;
    const rules = getRules();
    if (!rules.length) return;
    const me = store("UserStore")?.getCurrentUser?.()?.id;
    const authorId: string = message.author?.id;
    if (!authorId || authorId === me || store("RelationshipStore")?.isBlocked?.(authorId)) return;
    if (settings.store.skipFocused && store("SelectedChannelStore")?.getChannelId?.() === channelId && appActive()) return;

    const guildId: string | undefined = payload.guildId ?? message.guild_id ?? undefined;
    const quiet = isQuietAt(settings.store, new Date());
    const rule = findRule(rules, { content: String(message.content ?? ""), authorId, channelId, guildId }, quiet);
    if (!rule) return;

    const name = displayName(store("RelationshipStore")?.getNickname?.(authorId), message.author);
    const channel = store("ChannelStore")?.getChannel?.(channelId);
    const guild = guildId ? store("GuildStore")?.getGuild?.(guildId) : null;
    notifyState.shown++;
    showToast({
        title: notificationTitle(name, rule.name),
        body: notificationBody(guild ? String(guild.name ?? "") : undefined, channel?.name, String(message.content ?? "")),
        icon: avatarOf(message.author),
        onPress: () => openMessage(guildId, channelId, message.id)
    });
}

let dispatcher: any;
let active = false;
let stopWaiting: (() => void) | undefined;

export default definePlugin({
    name: NAME,
    description: "キーワードや特定の人、サーバーなど、自分で決めたルールで通知を受け取ります。おやすみ時間も設定できます。",
    note: "Windows 版はパソコンの通知を出しますが、iOS 版は Discord を開いている間だけ、画面の上の帯で知らせます（iPhone の通知は Discord のサーバーから届くため）。ルールの形は Windows 版と同じです",
    settings,
    start() {
        active = true;
        notifyState.status = "Discord の出来事を待っています";
        stopWaiting?.();
        stopWaiting = waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), d => {
            if (!active || dispatcher) return;
            try {
                d.subscribe("MESSAGE_CREATE", onMessage);
                dispatcher = d;
                notifyState.status = "動いている";
            } catch (err) {
                notifyState.status = "Discord の出来事につなげず";
                log("warn", "通知ルール: Discord の出来事につなげませんでした", err);
            }
        });
    },
    stop() {
        active = false;
        stopWaiting?.();
        stopWaiting = undefined;
        try { dispatcher?.unsubscribe?.("MESSAGE_CREATE", onMessage); } catch { }
        dispatcher = undefined;
        notifyState.status = "止まっている";
    }
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/keywordNotify（Equicord, GPL-3.0-or-later）の移植。
 * キーワード（正規表現）に当てはまるメッセージを知らせる。当てはめ方・許可リスト・除外リスト・優先の決め方は Windows 版と同じ。
 * Windows 版は当てはまったメッセージを「メンション」として Discord に知らせ、受信箱に「キーワード」のタブを足す。
 * iOS 版は画面の上の帯（showToast）で知らせ、当てはまったメッセージの一覧はこのプラグインのページに出す。
 * メンション扱いにするのは、設定でオンにしたときだけ（Discord 自身の通知と二重にならないように）。
 */

import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { getSettings, onSettingsChange, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { ChoiceChips } from "../../ui/controls";
import { closeSettings } from "../../ui/overlay";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { addToLog, findMatchingEntry, formatLogTime, type KeywordEntry, ListType, type LoggedMessage, MAX_CONTENT, type MessageLike, newEntry, normalizeEntries, regexError, splitHighlight } from "./match";

const NAME = "KeywordNotify";

export const keywordNotifyState = { status: "止まっている", matched: 0, toasts: 0, jump: "まだ使っていない", mention: "使っていない" };

// ---- 保存（Windows 版の DataStore の代わりに、Nexcord の設定に入れる） ----

function raw() {
    return getSettings().plugins[NAME] ?? {};
}

export function getEntries(): KeywordEntry[] {
    const ignoreBots = typeof raw().ignoreBots === "boolean" ? raw().ignoreBots as boolean : true;
    return normalizeEntries(raw().keywordEntries, ignoreBots);
}

function setEntries(entries: KeywordEntry[]) {
    updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], keywordEntries: entries }; });
}

export function getLog(): LoggedMessage[] {
    const list = raw().keywordLog;
    return Array.isArray(list) ? list.filter((m): m is LoggedMessage => !!m && typeof m === "object" && typeof (m as LoggedMessage).id === "string") : [];
}

function setLog(list: LoggedMessage[]) {
    updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], keywordLog: list }; });
}

// ---- 設定の画面（Windows 版の KeywordEntries） ----

/** 打ち終わって少ししたら保存する文字の欄 */
function Field(props: { value: string; placeholder: string; onChange: (value: string) => void; mono?: boolean; }) {
    const React = getReact();
    const { TextInput } = getReactNative();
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
    if (!TextInput) return null;
    return h(TextInput, {
        value: text,
        onChangeText: (next: string) => {
            setText(next);
            pending.current = next;
            clearTimeout(timer.current as number);
            timer.current = setTimeout(flush, 500);
        },
        onEndEditing: flush,
        placeholder: props.placeholder,
        placeholderTextColor: COLORS.muted,
        autoCapitalize: "none",
        autoCorrect: false,
        spellCheck: false,
        style: {
            flex: 1, color: COLORS.text, fontSize: 14, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8,
            borderWidth: 1, borderColor: COLORS.border, fontFamily: props.mono ? "Menlo" : undefined
        }
    });
}

function SwitchRow(props: { label: string; description?: string; value: boolean; onChange: (value: boolean) => void; }) {
    const { View, Text, Switch } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 10 }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ color: COLORS.text, fontSize: 15 }}>{props.label}</Text>
                {props.description ? <Text style={{ color: COLORS.muted, fontSize: 12 }}>{props.description}</Text> : null}
            </View>
            <Switch value={props.value} onValueChange={props.onChange} trackColor={{ true: COLORS.accent }} />
        </View>
    );
}

function SmallLink(props: { label: string; onPress: () => void; danger?: boolean; }) {
    const { Pressable, Text } = getReactNative();
    return h(Pressable, { onPress: props.onPress, hitSlop: 8 },
        <Text style={{ color: props.danger ? COLORS.danger : COLORS.accent, fontSize: 14, fontWeight: "600" }}>{props.label}</Text>);
}

/** ID の一覧（Windows 版の ListedIds）。1 行に 1 つの ID */
function IdList(props: { title: string; description: string; ids: string[]; onChange: (ids: string[]) => void; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ marginTop: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
                <View style={{ flex: 1 }}>
                    <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: "700" }}>{props.title}</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 12 }}>{props.description}</Text>
                </View>
                <SmallLink label="ID を追加" onPress={() => props.onChange([...props.ids, ""])} />
            </View>
            {props.ids.map((id, index) => h(View, { key: `${index}:${props.ids.length}`, style: { flexDirection: "row", alignItems: "center", marginTop: 6 } },
                h(Field, { value: id, placeholder: "ID", mono: true, onChange: (v: string) => props.onChange(props.ids.map((x, i) => i === index ? v.trim() : x)) }),
                h(Pressable, { onPress: () => props.onChange(props.ids.filter((_, i) => i !== index)), hitSlop: 8, accessibilityLabel: "この ID を消す" },
                    <Text style={{ color: COLORS.muted, fontSize: 20, marginLeft: 10 }}>×</Text>)))}
        </View>
    );
}

function KeywordEntries() {
    const React = getReact();
    const { View, Text, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    const [open, setOpen] = React.useState<number>(-1);
    const entries = getEntries();
    const change = (index: number, patch: Partial<KeywordEntry>) => {
        setEntries(getEntries().map((e, i) => i === index ? { ...e, ...patch } : e));
        rerender();
    };
    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>キーワードを管理する</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>
                キーワードは正規表現で書けます（例: nexcord|リリース）。本文と埋め込みの題名・説明・項目に当てはめます。ID は Discord の「開発者モード」をオンにして、長押しのメニューからコピーできます。
            </Text>
            {entries.length ? null : <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 10 }}>まだキーワードがありません。</Text>}
            {entries.map((entry, i) => {
                const expanded = open === i;
                const error = regexError(entry.regex);
                return h(View, { key: String(i), style: { marginTop: 12, borderRadius: 12, borderWidth: 1, borderColor: error ? COLORS.danger : COLORS.border, overflow: "hidden" } },
                    h(Pressable, { onPress: () => setOpen(expanded ? -1 : i), style: ({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.6 : 1 }) },
                        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10 }}>
                            <View style={{ flex: 1 }}>
                                <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "600" }}>キーワード {i + 1}</Text>
                                <Text numberOfLines={1} style={{ color: entry.regex ? COLORS.muted : COLORS.danger, fontSize: 12, fontFamily: "Menlo" }}>{entry.regex || "まだ入っていません"}</Text>
                            </View>
                            <Text style={{ color: COLORS.muted, fontSize: 18 }}>{expanded ? "⌃" : "⌄"}</Text>
                        </View>),
                    expanded ? <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
                        <View style={{ flexDirection: "row", alignItems: "center" }}>
                            {h(Field, { value: entry.regex, placeholder: "example|regex", mono: true, onChange: (v: string) => change(i, { regex: v }) })}
                        </View>
                        {error ? <Text style={{ color: COLORS.danger, fontSize: 12, marginTop: 4 }}>正規表現として読めません: {error}</Text> : null}
                        <SwitchRow label="大文字と小文字を区別しない" value={entry.ignoreCase} onChange={v => change(i, { ignoreCase: v })} />
                        <SwitchRow label="ボットを無視する" description="ボットからのメッセージを無視します" value={entry.ignoreBots ?? false} onChange={v => change(i, { ignoreBots: v })} />
                        <IdList title="許可リスト" description="入れると、この人・チャンネル・サーバーのメッセージだけを見ます" ids={entry.whitelist} onChange={ids => change(i, { whitelist: ids })} />
                        <IdList title="除外リスト" description="この人・チャンネル・サーバーのメッセージは見ません" ids={entry.blacklist} onChange={ids => change(i, { blacklist: ids })} />
                        <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: "700", marginTop: 12 }}>優先するリスト（上級者向け）</Text>
                        <Text style={{ color: COLORS.muted, fontSize: 12 }}>メッセージが両方のリストに当てはまったときに、どちらを優先するか。迷ったら「除外リスト」のままにしてください。</Text>
                        <ChoiceChips
                            options={[{ label: "許可リスト", value: ListType.Whitelist }, { label: "除外リスト", value: ListType.BlackList }]}
                            value={entry.listPriority}
                            onChange={v => change(i, { listPriority: v })}
                            c={COLORS}
                        />
                        <View style={{ marginTop: 8 }}>
                            <SmallLink label="このキーワードを削除" danger onPress={() => { setEntries(getEntries().filter((_, k) => k !== i)); setOpen(-1); rerender(); }} />
                        </View>
                    </View> : null);
            })}
            {h(Pressable, { onPress: () => { setEntries([...getEntries(), newEntry()]); setOpen(entries.length); rerender(); }, style: { marginTop: 12 } },
                <View style={{ borderRadius: 10, paddingVertical: 10, alignItems: "center", backgroundColor: COLORS.accent }}>
                    <Text style={{ color: "#ffffff", fontSize: 15, fontWeight: "700" }}>キーワードを追加</Text>
                </View>)}
        </View>
    );
}

const settings = definePluginSettings({
    keywords: { type: "component", label: "キーワードを管理する", component: KeywordEntries },
    amountToKeep: { type: "number", label: "一覧に残すメッセージの数", description: "これより古いものは一覧から消えます", default: 50, min: 1, max: 500 },
    notify: { type: "boolean", label: "画面の上の帯で知らせる", description: "見ているチャンネルのメッセージは知らせません（一覧には入ります）", default: true },
    markAsMention: {
        type: "boolean",
        label: "メンションとして扱う",
        description: "Windows 版と同じく、当てはまったメッセージを自分へのメンションとして Discord に渡します。メンションの数や Discord 自身の通知にも出ます",
        default: false
    },
    ignoreBots: { type: "boolean", label: "ボットからのメッセージを無視する", description: "新しいキーワードの初期値", default: true, hidden: true }
});

// ---- Discord の中身 ----

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;

function myId(): string | undefined {
    try { return store("UserStore")?.getCurrentUser?.()?.id; } catch { return undefined; }
}

function guildOf(message: any, payload?: any): string | undefined {
    const direct = payload?.guildId ?? message?.guild_id;
    if (typeof direct === "string" && direct) return direct;
    try { return store("ChannelStore")?.getChannel?.(message?.channel_id)?.guild_id ?? undefined; } catch { return undefined; }
}

function avatarOf(id: string, avatar?: string | null) {
    return avatar ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=64` : undefined;
}

function nameOf(author: any): string {
    let nick: string | undefined;
    try { nick = store("RelationshipStore")?.getNickname?.(author.id); } catch { }
    return nick ?? author.global_name ?? author.globalName ?? author.username ?? "?";
}

function placeOf(channelId: string, guildId?: string) {
    try {
        const channel = store("ChannelStore")?.getChannel?.(channelId);
        const guild = guildId ? store("GuildStore")?.getGuild?.(guildId) : null;
        if (guild) return `${guild.name} #${channel?.name ?? ""}`;
        return channel?.name ? `#${channel.name}` : "DM";
    } catch {
        return guildId ? "サーバー" : "DM";
    }
}

/**
 * メッセージの場所へ移る（Discord の版によっては動かない）。
 * 開いている Nexcord の画面を閉じてから、Discord の移動の仕組みを順に試す。
 */
export function jumpToMessage(guildId: string | undefined, channelId: string, messageId: string) {
    closeSettings();
    const router = find(byProps("transitionTo"));
    if (typeof router?.transitionTo === "function") {
        try {
            router.transitionTo(`/channels/${guildId ?? "@me"}/${channelId}/${messageId}`);
            keywordNotifyState.jump = "transitionTo";
            return true;
        } catch { }
    }
    const jumper = find(byProps("jumpToMessage"));
    if (typeof jumper?.jumpToMessage === "function") {
        try {
            jumper.jumpToMessage({ channelId, messageId, flash: true });
            keywordNotifyState.jump = "jumpToMessage";
            return true;
        } catch { }
    }
    const actions = find(byProps("selectChannel"));
    if (typeof actions?.selectChannel === "function") {
        try {
            actions.selectChannel({ guildId: guildId ?? null, channelId, messageId });
            keywordNotifyState.jump = "selectChannel";
            return true;
        } catch { }
    }
    keywordNotifyState.jump = "移る仕組みが見つからない";
    return false;
}

const logListeners = new Set<() => void>();
function emitLog() {
    for (const l of logListeners) {
        try { l(); } catch { }
    }
}

function toLogged(message: any, guildId: string | undefined): LoggedMessage | null {
    const author = message?.author;
    if (typeof message?.id !== "string" || typeof message?.channel_id !== "string" || typeof author?.id !== "string") return null;
    const content = String(message.content || (message.embeds?.length ? "（埋め込み）" : message.attachments?.length ? "（添付ファイル）" : ""));
    const timestamp = typeof message.timestamp === "string" ? message.timestamp
        : message.timestamp instanceof Date ? message.timestamp.toISOString() : new Date().toISOString();
    return {
        id: message.id,
        channelId: message.channel_id,
        guildId,
        content: content.length > MAX_CONTENT ? content.slice(0, MAX_CONTENT) + "…" : content,
        authorId: author.id,
        authorName: nameOf(author),
        avatar: avatarOf(author.id, author.avatar),
        timestamp
    };
}

/** メッセージを調べて、当てはまれば一覧に入れる形にして返す（自分のメッセージは入れない。Windows 版と同じ） */
function check(message: any, payload: any, entries: KeywordEntry[], me: string | undefined): LoggedMessage | null {
    if (!message?.author?.id || typeof message.channel_id !== "string") return null;
    if (message.author.id === me) return null;
    const guildId = guildOf(message, payload);
    if (!findMatchingEntry(entries, message as MessageLike, guildId)) return null;
    return toLogged(message, guildId);
}

/** 一覧に足して保存する。実際に入ったものだけを返す */
function record(found: LoggedMessage[]): LoggedMessage[] {
    if (!found.length) return [];
    const before = getLog();
    let next = before;
    for (const m of found) next = addToLog(next, m, settings.store.amountToKeep);
    if (next === before) return [];
    const added = found.filter(m => !before.some(b => b.id === m.id) && next.some(n => n.id === m.id));
    if (!added.length) return [];
    keywordNotifyState.matched += added.length;
    setLog(next);
    emitLog();
    return added;
}

function onMessageCreate(payload: any) {
    try {
        const message = payload?.message;
        if (!message || payload.optimistic) return;
        const entries = getEntries();
        if (!entries.length) return;
        const found = check(message, payload, entries, myId());
        const logged = found && record([found])[0];
        if (!logged) return;
        if (!settings.store.notify) return;
        let focused: string | undefined;
        try { focused = store("SelectedChannelStore")?.getChannelId?.(); } catch { }
        if (focused === logged.channelId) return;
        keywordNotifyState.toasts++;
        showToast({
            title: `${logged.authorName}（キーワード）`,
            body: `${placeOf(logged.channelId, logged.guildId)}: ${logged.content.length > 180 ? logged.content.slice(0, 180) + "…" : logged.content}`,
            icon: logged.avatar,
            onPress: () => jumpToMessage(logged.guildId, logged.channelId, logged.id)
        });
    } catch (err) {
        log("error", "KeywordNotify: メッセージを調べられませんでした", err);
    }
}

/** 編集されたメッセージと、読み込んだ過去のメッセージは、一覧に入れるだけ（帯は出さない） */
function onMessageUpdate(payload: any) {
    try {
        const entries = getEntries();
        if (!entries.length) return;
        const found = check(payload?.message, payload, entries, myId());
        if (found) record([found]);
    } catch (err) {
        log("error", "KeywordNotify: 編集されたメッセージを調べられませんでした", err);
    }
}

function onLoadMessages(payload: any) {
    try {
        const entries = getEntries();
        const messages = payload?.messages;
        if (!entries.length || !Array.isArray(messages)) return;
        const me = myId();
        const found: LoggedMessage[] = [];
        for (const message of messages) {
            const m = check(message, payload, entries, me);
            if (m) found.push(m);
        }
        record(found);
    } catch (err) {
        log("error", "KeywordNotify: 読み込んだメッセージを調べられませんでした", err);
    }
}

/**
 * メンションとして扱う（Windows 版と同じ。Discord が受け取る前のメッセージの mentions に自分を足す）。
 * 何があっても false を返す（true を返すと Discord がその出来事を捨ててしまう）。
 */
function mentionInterceptor(event: any) {
    try {
        if (!settings.store.markAsMention) return false;
        const type = event?.type;
        const messages = type === "MESSAGE_CREATE" || type === "MESSAGE_UPDATE" ? [event.message]
            : type === "LOAD_MESSAGES_SUCCESS" && Array.isArray(event.messages) ? event.messages : null;
        if (!messages) return false;
        const entries = getEntries();
        if (!entries.length) return false;
        const me = myId();
        if (!me) return false;
        for (const m of messages) {
            if (!m?.author?.id || m.author.id === me || !Array.isArray(m.mentions)) continue;
            if (m.mentions.some((u: any) => u?.id === me)) continue;
            if (findMatchingEntry(entries, m as MessageLike, guildOf(m, event))) m.mentions.push({ id: me });
        }
    } catch { }
    return false;
}

// ---- プラグインのページ：当てはまったメッセージの一覧 ----

function Avatar(props: { uri?: string; name: string; }) {
    const { View, Text, Image } = getReactNative();
    if (props.uri && Image) return h(Image, { source: { uri: props.uri }, style: { width: 36, height: 36, borderRadius: 18 } });
    return (
        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.accent }}>
            <Text style={{ color: "#ffffff", fontSize: 15, fontWeight: "700" }}>{props.name.slice(0, 1).toUpperCase()}</Text>
        </View>
    );
}

function KeywordLogPage() {
    const React = getReact();
    const { View, Text, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        logListeners.add(rerender);
        const off = onSettingsChange(rerender);
        return () => { logListeners.delete(rerender); off(); };
    }, []);
    const list = getLog();
    const entries = getEntries();
    const now = new Date();
    return (
        <View style={{ padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
                <View style={{ flex: 1 }}>
                    <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: "700" }}>当てはまったメッセージ</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 12 }}>{list.length ? `${list.length} 件・押すとそのメッセージへ移ります` : "Discord を開いている間に当てはまったものが入ります"}</Text>
                </View>
                {list.length ? <SmallLink label="すべて消す" danger onPress={() => { setLog([]); rerender(); }} /> : null}
            </View>
            {!entries.length ? <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 10 }}>まだキーワードがありません。下の「設定」で追加できます。</Text> : null}
            {entries.length && !list.length ? <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 10 }}>まだありません。</Text> : null}
            {list.map((m, i) => {
                const [before, hit, after] = splitHighlight(m.content, entries);
                return h(Pressable, {
                    key: m.id,
                    onPress: () => jumpToMessage(m.guildId, m.channelId, m.id),
                    style: ({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.6 : 1 })
                },
                <View style={{ flexDirection: "row", paddingVertical: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: COLORS.border }}>
                    <Avatar uri={m.avatar} name={m.authorName} />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                        <View style={{ flexDirection: "row", alignItems: "center" }}>
                            <Text numberOfLines={1} style={{ flex: 1, color: COLORS.text, fontSize: 15, fontWeight: "700" }}>{m.authorName}</Text>
                            <Text style={{ color: COLORS.muted, fontSize: 12, marginLeft: 6 }}>{formatLogTime(m.timestamp, now)}</Text>
                        </View>
                        <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 12 }}>{placeOf(m.channelId, m.guildId)}</Text>
                        <Text numberOfLines={4} style={{ color: COLORS.text, fontSize: 14, marginTop: 3 }}>
                            {before}
                            {hit ? <Text style={{ color: COLORS.accent, fontWeight: "700" }}>{hit}</Text> : null}
                            {after}
                        </Text>
                    </View>
                    {h(Pressable, { onPress: () => { setLog(getLog().filter(x => x.id !== m.id)); rerender(); }, hitSlop: 10, accessibilityLabel: "一覧から消す" },
                        <Text style={{ color: COLORS.muted, fontSize: 18, marginLeft: 8 }}>×</Text>)}
                </View>);
            })}
        </View>
    );
}

// ---- 開始と停止 ----

const EVENTS: [string, (payload: any) => void][] = [
    ["MESSAGE_CREATE", onMessageCreate],
    ["MESSAGE_UPDATE", onMessageUpdate],
    ["LOAD_MESSAGES_SUCCESS", onLoadMessages]
];

let dispatcher: any;
/** Discord の出来事の配り手を待つのをやめる関数 */
let cancelWait: (() => void) | undefined;
let active = false;
let interceptorAdded = false;

export default definePlugin({
    name: NAME,
    description: "メッセージが特定のキーワードまたは正規表現に当てはまったときに知らせます",
    note: "Windows 版は当てはまったメッセージをメンションとして知らせ、受信箱に「キーワード」のタブを足します。iOS 版は Discord を開いている間だけ画面の上の帯で知らせ、一覧はこのページに出します（受信箱には出ません）。メンションとして扱うのは設定でオンにしたときだけです",
    settings,
    Page: KeywordLogPage,
    start() {
        active = true;
        keywordNotifyState.status = "Discord の出来事を待っています";
        // 古い形の項目を、いまの形にそろえて保存し直す（Windows 版の start と同じ）
        if (Array.isArray(raw().keywordEntries)) {
            const normalized = getEntries();
            if (JSON.stringify(normalized) !== JSON.stringify(raw().keywordEntries)) setEntries(normalized);
        }
        cancelWait = waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), d => {
            if (!active || dispatcher) return;
            dispatcher = d;
            for (const [type, handler] of EVENTS) d.subscribe(type, handler);
            if (typeof d.addInterceptor === "function") {
                try {
                    d.addInterceptor(mentionInterceptor);
                    interceptorAdded = true;
                    keywordNotifyState.mention = "使える";
                } catch (err) {
                    keywordNotifyState.mention = "組み込めず";
                    log("warn", "KeywordNotify: メンションとして扱う仕組みに組み込めませんでした", err);
                }
            } else {
                keywordNotifyState.mention = "addInterceptor が見つからない";
            }
            keywordNotifyState.status = "動いている";
        });
    },
    stop() {
        active = false;
        cancelWait?.();
        cancelWait = undefined;
        const d = dispatcher;
        dispatcher = undefined;
        if (d) {
            for (const [type, handler] of EVENTS) {
                try { d.unsubscribe?.(type, handler); } catch { }
            }
            if (interceptorAdded) {
                try {
                    const list = d._interceptors;
                    const index = Array.isArray(list) ? list.indexOf(mentionInterceptor) : -1;
                    if (index > -1) list.splice(index, 1);
                } catch { }
            }
        }
        interceptorAdded = false;
        keywordNotifyState.status = "止まっている";
    }
});

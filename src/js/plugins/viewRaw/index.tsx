/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/viewRaw（Vencord, GPL-3.0-or-later, by KingFish, Ven, rad, ImLvna）の移植。
 * Windows 版はメッセージの横のボタン（左クリック・右クリック）と右クリックのメニューから開く。
 * iOS 版はメッセージを長押ししたときのメニュー（api/actionSheet.ts）から開き、Nexcord の画面で生データを見せる。
 * サーバー・チャンネルなどの右クリックのメニューは iOS 版にないので、プラグインのページに
 * 「リンクを貼ると生データを見せる」道具を置く（長押しのメニューが見つからないときにも使える）。
 */

import { actionSheetState, addMessageAction } from "../../api/actionSheet";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { byStoreName, find } from "../../metro";
import { copyToClipboard, readClipboard } from "../../native/modules";
import { panelColors } from "../../theme";
import { ChoiceChips } from "../../ui/controls";
import { addOverlayLayer } from "../../ui/overlay";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { cleanMessage, clipForDisplay, parseDiscordLink, rawContentOf, redactUser, toPlain, toRawJson } from "./raw";

const settings = definePluginSettings({
    clickMethod: {
        type: "select",
        label: "長押しのメニューの「生データ」を押したとき",
        description: "Windows 版のメッセージのボタンの、左クリックと右クリックの役目にあたります。",
        options: [
            { label: "生データを表示する（左クリック）", value: "Left" },
            { label: "生の内容をコピーする（右クリック）", value: "Right" }
        ],
        default: "Left"
    },
    messageContextMenu: {
        type: "boolean",
        label: "長押しのメニューに、もう一方の操作も並べる",
        description: "Windows 版の「メッセージの右クリックメニューに表示する」にあたります。オンにすると、表示とコピーの両方を長押しのメニューに出します。",
        default: false
    },
    sortKeys: { type: "boolean", label: "生データのキーをアルファベット順に並べる", default: true },
    stripSensitiveData: { type: "boolean", label: "メールアドレスや電話番号などの機密データを生データから取り除く", default: true }
});

/** 診断に出す状態 */
export const viewRawState = { status: "止まっている", opened: 0 };

export interface RawView {
    /** 何の生データか（メッセージ・チャンネル・サーバー・ユーザー） */
    kind: string;
    json: string;
    /** メッセージの生の内容（あれば） */
    content?: string;
}

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;

/** メッセージの生データ（Windows 版の openViewRawModalMessage と同じ中身） */
export function messageView(message: any): RawView {
    const content = typeof message?.content === "string" && message.content ? message.content : undefined;
    return { kind: "メッセージ", json: toRawJson(cleanMessage(message, settings.store.stripSensitiveData), settings.store.sortKeys), content };
}

function dataView(kind: string, data: unknown, isUser = false): RawView {
    const plain = toPlain(data);
    return { kind, json: toRawJson(isUser ? redactUser(plain, settings.store.stripSensitiveData) : plain, settings.store.sortKeys) };
}

// ---- 生データの画面 ----

function Button(props: { label: string; onPress: () => void; primary?: boolean; }) {
    const { Pressable, Text, View } = getReactNative();
    return h(Pressable, {
        onPress: props.onPress,
        accessibilityRole: "button",
        style: ({ pressed }: { pressed: boolean; }) => ({ margin: 4, opacity: pressed ? 0.6 : 1 })
    }, <View style={{
        paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1,
        backgroundColor: props.primary ? COLORS.accent : COLORS.card, borderColor: props.primary ? COLORS.accent : COLORS.border
    }}>
        <Text style={{ color: props.primary ? "#ffffff" : COLORS.text, fontSize: 14, fontWeight: "600" }}>{props.label}</Text>
    </View>);
}

function Heading(props: { title: string; }) {
    const { Text } = getReactNative();
    return <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "700", letterSpacing: 0.5, marginTop: 14, marginBottom: 8, marginLeft: 2 }}>{props.title}</Text>;
}

function CodeBox(props: { text: string; }) {
    const { View, Text } = getReactNative();
    const { text, clipped } = clipForDisplay(props.text);
    return (
        <View style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card }}>
            <Text selectable style={{ color: COLORS.text, fontSize: 12, lineHeight: 17, fontFamily: "Menlo" }}>{text || "（空です）"}</Text>
            {clipped ? <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 8 }}>長いので途中まで表示しています。全部は「コピー」で取り出せます。</Text> : null}
        </View>
    );
}

/** 生データとコピーのボタン（Nexcord の画面とプラグインのページの両方で使う） */
export function RawViewer(props: { view: RawView; }) {
    const React = getReact();
    const { View, Text } = getReactNative();
    const { view } = props;
    const [notice, setNotice] = React.useState("");
    const copy = (text: string, what: string) => setNotice(copyToClipboard(text) ? `${what}をコピーしました` : "コピーできませんでした");
    return (
        <View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4 }}>
                <Button primary label={`${view.kind}のデータをコピー`} onPress={() => copy(view.json, `${view.kind}のデータ`)} />
                {view.content ? <Button label="生の内容をコピー" onPress={() => copy(view.content!, "内容")} /> : null}
            </View>
            {notice ? <Text style={{ color: COLORS.accent, fontSize: 13, marginTop: 6, marginLeft: 2 }}>{notice}</Text> : null}
            {view.content ? <Heading title="メッセージの内容" /> : null}
            {view.content ? <CodeBox text={view.content} /> : null}
            <Heading title={`${view.kind}のデータ`} />
            <CodeBox text={view.json} />
        </View>
    );
}

let shown: RawView | null = null;
let visible = false;
const listeners = new Set<() => void>();
function emit() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

/** Nexcord の画面で生データを開く */
export function openRawView(view: RawView) {
    shown = view;
    visible = true;
    viewRawState.opened++;
    emit();
}

function closeRawView() {
    visible = false;
    emit();
}

/** Discord の画面の上に重ねる、生データの画面（下からせり上がる iOS のシート） */
function RawLayer() {
    const React = getReact();
    const { Modal, View, Text, ScrollView, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        listeners.add(rerender);
        return () => { listeners.delete(rerender); };
    }, []);
    const view = shown;
    if (visible) Object.assign(COLORS, panelColors());
    return (
        <Modal visible={visible && !!view} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeRawView}>
            {view ? (
                <View style={{ flex: 1, backgroundColor: COLORS.base }}>
                    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>
                        <View style={{ flex: 1 }}>
                            <Text style={{ color: COLORS.text, fontSize: 24, fontWeight: "800" }}>{view.kind}の生データ</Text>
                            <Text style={{ color: COLORS.muted, fontSize: 13 }}>ViewRaw</Text>
                        </View>
                        {h(Pressable, { onPress: closeRawView, hitSlop: 12, accessibilityRole: "button", style: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: COLORS.card } },
                            <Text style={{ color: COLORS.accent, fontSize: 15, fontWeight: "700" }}>閉じる</Text>)}
                    </View>
                    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
                        {h(RawViewer, { key: `${viewRawState.opened}`, view })}
                    </ScrollView>
                </View>
            ) : null}
        </Modal>
    );
}

// ---- 長押しのメニュー ----

function viewMessage(message: any) {
    openRawView(messageView(message));
}

/** 生の内容をコピーする（Windows 版の copyMessage） */
function copyMessage(message: any) {
    const content = rawContentOf(message);
    if (!content) return showToast({ title: "空のメッセージはコピーできません" });
    showToast({ title: copyToClipboard(content) ? "内容をコピーしました" : "コピーできませんでした" });
}

const VIEW_ICONS = ["CodeIcon", "BracesIcon", "ChatMarkUnreadIcon", "ic_chat_bubble_16px"];
const COPY_ICONS = ["CopyIcon", "ic_message_copy"];

// ---- プラグインのページ：リンクから生データを見る ----

type Kind = "message" | "user" | "channel" | "guild";
const KIND_LABELS: Record<Kind, string> = { message: "メッセージ", user: "送った人", channel: "チャンネル", guild: "サーバー" };

/** リンクから、見られる生データを集める */
export function lookupLink(text: string): { views: Partial<Record<Kind, RawView>>; error?: string; } {
    const link = parseDiscordLink(text);
    if (!link) return { views: {}, error: "リンクの形が違います。メッセージを長押しして「リンクをコピー」で取ったリンクを貼ってください。" };
    const views: Partial<Record<Kind, RawView>> = {};
    let error: string | undefined;
    try {
        if (link.channelId && link.messageId) {
            const message = store("MessageStore")?.getMessage?.(link.channelId, link.messageId);
            if (message) {
                views.message = messageView(message);
                const authorId = message.author?.id;
                const user = (authorId ? store("UserStore")?.getUser?.(authorId) : undefined) ?? message.author;
                if (user) views.user = dataView("ユーザー", user, true);
            } else {
                error = "このメッセージは、まだ Discord に読み込まれていません。そのチャンネルを開いてメッセージが見えるところまで動かしてから、もう一度試してください。";
            }
        }
        if (link.channelId) {
            const channel = store("ChannelStore")?.getChannel?.(link.channelId);
            if (channel) views.channel = dataView("チャンネル", channel);
        }
        if (link.guildId) {
            const guild = store("GuildStore")?.getGuild?.(link.guildId);
            if (guild) views.guild = dataView("サーバー", guild);
        }
    } catch (err) {
        return { views: {}, error: `読み出せませんでした（${String(err)}）` };
    }
    if (!Object.keys(views).length) error = error ?? "見つかりませんでした。参加しているサーバーやチャンネルのリンクか確かめてください。";
    return { views, error };
}

function RawLookup() {
    const React = getReact();
    const { View, Text, TextInput } = getReactNative();
    const [link, setLink] = React.useState("");
    const [result, setResult] = React.useState<ReturnType<typeof lookupLink> | null>(null);
    const [kind, setKind] = React.useState<Kind>("message");

    const show = (text: string) => {
        const next = lookupLink(text);
        const first = (Object.keys(KIND_LABELS) as Kind[]).find(k => next.views[k]);
        if (first) setKind(first);
        setResult(next);
    };
    const paste = () => {
        readClipboard().then(value => {
            const text = value?.trim() ?? "";
            if (!text) return setResult({ views: {}, error: "クリップボードが空です。" });
            setLink(text);
            show(text);
        }).catch(() => setResult({ views: {}, error: "クリップボードを読めませんでした。" }));
    };

    const kinds = result ? (Object.keys(KIND_LABELS) as Kind[]).filter(k => result.views[k]) : [];
    const view = result?.views[kind];
    const sheetFound = actionSheetState.found;
    return (
        <View style={{ padding: 16 }}>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>リンクから生データを見る</Text>
            <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 4 }}>
                メッセージ・チャンネル・サーバーのリンクを貼ると、その生データを表示します。メッセージは、Discord に読み込まれているものだけ見られます。
            </Text>
            {TextInput ? <TextInput
                value={link}
                onChangeText={setLink}
                onSubmitEditing={() => show(link)}
                placeholder="https://discord.com/channels/…"
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                style={{ color: COLORS.text, fontSize: 14, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.base }}
            /> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 6, marginHorizontal: -4 }}>
                <Button primary label="貼り付けて表示" onPress={paste} />
                <Button label="表示" onPress={() => show(link)} />
            </View>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 8 }}>
                {sheetFound
                    ? `メッセージを長押ししたときのメニューにも「生データを見る」が出ます（${actionSheetState.method}）。`
                    : "メッセージを長押ししたときのメニューは、まだ見つかっていません。メッセージを一度長押しすると見つかることがあります。"}
            </Text>
            {result?.error ? <Text style={{ color: COLORS.danger, fontSize: 13, marginTop: 10 }}>{result.error}</Text> : null}
            {kinds.length > 1 ? <ChoiceChips c={COLORS} options={kinds.map(k => ({ label: KIND_LABELS[k], value: k }))} value={kind} onChange={(k: Kind) => setKind(k)} /> : null}
            {view ? <View style={{ marginTop: 10 }}>{h(RawViewer, { key: kind, view })}</View> : null}
        </View>
    );
}

let offs: (() => void)[] = [];

export default definePlugin({
    name: "ViewRaw",
    description: "メッセージ、チャンネル、サーバーの生のデータを表示したり、コピーしたりできます",
    note: "Windows 版はメッセージの横のボタンと右クリックのメニューから開きます。iOS 版は、メッセージを長押ししたときのメニューの「生データを見る」から開きます（左クリックと右クリックの役目は設定で選べます）。サーバー・チャンネル・ユーザー・ロールの右クリックのメニューは iOS 版にないため、このページにリンクを貼って見る道具を置きました。ロールとプロフィールの生データは、iOS 版では見られません。",
    settings,
    Page: RawLookup,
    start() {
        const primaryIsCopy = () => settings.store.clickMethod === "Right";
        try {
            offs.push(addMessageAction({
                id: "view-raw",
                label: () => primaryIsCopy() ? "生の内容をコピー" : "生データを見る",
                icon: () => primaryIsCopy() ? [...COPY_ICONS, ...VIEW_ICONS] : [...VIEW_ICONS, ...COPY_ICONS],
                onPress: message => primaryIsCopy() ? copyMessage(message) : viewMessage(message)
            }));
            offs.push(addMessageAction({
                id: "view-raw-other",
                label: () => primaryIsCopy() ? "生データを見る" : "生の内容をコピー",
                icon: () => primaryIsCopy() ? [...VIEW_ICONS, ...COPY_ICONS] : [...COPY_ICONS, ...VIEW_ICONS],
                filter: () => settings.store.messageContextMenu,
                onPress: message => primaryIsCopy() ? viewMessage(message) : copyMessage(message)
            }));
            offs.push(addOverlayLayer("ViewRaw", RawLayer));
            viewRawState.status = "動いている";
        } catch (err) {
            viewRawState.status = `始められませんでした（${String(err)}）`;
        }
    },
    stop() {
        for (const off of offs.splice(0)) {
            try { off(); } catch { }
        }
        visible = false;
        shown = null;
        offs = [];
        viewRawState.status = "止まっている";
    }
});

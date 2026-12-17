/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/translate（Vencord, GPL-3.0-or-later, by Ven, AshtonMemer, koish1）の移植。
 * Windows 版の Translate+（src/equicordplugins/translatePlus）も読んだが、Translate+ だけにある創作言語（トキポナなど）は
 * Windows 版にない別のサーバーを使うので移していない。Google 翻訳の入口だけ Translate+ と同じものを使う（translator.ts）。
 * Windows 版はメッセージの下に訳を出す。iOS 版は、メッセージを長押ししたときのメニュー（api/actionSheet.ts）の「翻訳」から、
 * Nexcord の画面に訳を出す。送るメッセージの自動翻訳は、Discord の sendMessage を包んで、訳し終えてから送る
 * （api/messageEvents.ts の送信前の処理は通信を待てないため）。
 */

import { actionSheetState, addMessageAction } from "../../api/actionSheet";
import { instead } from "../../api/patcher";
import { definePlugin } from "../../api/plugins";
import { log } from "../../logger";
import { byProps, waitFor } from "../../metro";
import { copyToClipboard } from "../../native/modules";
import { panelColors } from "../../theme";
import { addOverlayLayer } from "../../ui/overlay";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { favoriteLanguages, languageLabel, SERVICE_LABELS, type Service } from "./languages";
import { resetLanguageDefaults, settings } from "./settings";
import { deeplTranslate, fallbackToGoogle, googleTranslate, kagiTranslate, messageContentOf, type TranslationValue } from "./translator";

/** 診断に出す状態 */
export const translateState = { status: "止まっている", autoTranslate: "使っていない", translated: 0, autoTranslated: 0, lastError: "" };

export interface TranslateResult extends TranslationValue {
    service: string;
    /** DeepL の代わりに Google 翻訳で訳した、などの知らせ */
    notice?: string;
}

/** 設定に従って訳す（Windows 版の translate）。to を渡すと、翻訳先だけその言語にする */
export async function translate(kind: "received" | "sent", text: string, to?: string): Promise<TranslateResult> {
    const s = settings.store;
    const service = s.service as Service;
    const from = kind === "received" ? s.receivedInput : s.sentInput;
    const target = to ?? (kind === "received" ? s.receivedOutput : s.sentOutput);
    try {
        let result: TranslateResult;
        if (service === "google") {
            result = { ...await googleTranslate(text, from, target), service: SERVICE_LABELS.google };
        } else if (service === "kagi") {
            result = { ...await kagiTranslate(text, from, target, s.kagiSession.trim()), service: SERVICE_LABELS.kagi };
        } else if (!s.deeplApiKey.trim()) {
            // Windows 版と同じく、キーがなければ Google 翻訳に切り替える
            s.service = "google";
            resetLanguageDefaults();
            result = { ...await fallbackToGoogle(text, from, target), service: SERVICE_LABELS.google, notice: "DeepL の API キーが入っていないので、Google 翻訳に切り替えました。" };
        } else {
            const deepl = await deeplTranslate(text, from, target, s.deeplApiKey.trim(), service === "deepl-pro");
            result = deepl.kind === "ok"
                ? { ...deepl.value, service: SERVICE_LABELS[service] }
                : { ...await fallbackToGoogle(text, from, target), service: SERVICE_LABELS.google, notice: "DeepL の使える量の上限に達したので、Google 翻訳で訳しました。" };
        }
        translateState.translated++;
        return result;
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        translateState.lastError = message;
        throw new Error(message || "翻訳できませんでした");
    }
}

function Button(props: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean; }) {
    const { Pressable, Text, View } = getReactNative();
    return h(Pressable, {
        onPress: props.disabled ? undefined : props.onPress,
        accessibilityRole: "button",
        style: ({ pressed }: { pressed: boolean; }) => ({ margin: 4, opacity: props.disabled ? 0.45 : pressed ? 0.6 : 1 })
    }, <View style={{
        paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1,
        backgroundColor: props.primary ? COLORS.accent : COLORS.card, borderColor: props.primary ? COLORS.accent : COLORS.border
    }}>
        <Text style={{ color: props.primary ? "#ffffff" : COLORS.text, fontSize: 14, fontWeight: "600" }}>{props.label}</Text>
    </View>);
}

/** 訳す・訳を見せる部品（Nexcord の画面とプラグインのページの両方で使う） */
function TranslationView(props: { text: string; kind: "received" | "sent"; showOriginal?: boolean; }) {
    const React = getReact();
    const { View, Text, ActivityIndicator, Pressable } = getReactNative();
    const [state, setState] = React.useState<{ busy: boolean; result?: TranslateResult; error?: string; }>({ busy: true });
    const [target, setTarget] = React.useState<string | undefined>(undefined);
    const [copied, setCopied] = React.useState(false);
    const alive = React.useRef(true);
    React.useEffect(() => () => { alive.current = false; }, []);
    React.useEffect(() => {
        setState({ busy: true });
        setCopied(false);
        translate(props.kind, props.text, target)
            .then(result => { if (alive.current) setState({ busy: false, result }); })
            .catch((err: unknown) => { if (alive.current) setState({ busy: false, error: err instanceof Error ? err.message : String(err) }); });
    }, [props.text, props.kind, target]);

    const service = settings.store.service as Service;
    const current = target ?? (props.kind === "received" ? settings.store.receivedOutput : settings.store.sentOutput);
    const { result } = state;
    return (
        <View>
            <View style={{ padding: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card }}>
                {state.busy ? (
                    <View style={{ flexDirection: "row", alignItems: "center" }}>
                        {ActivityIndicator ? <ActivityIndicator color={COLORS.accent} size="small" style={{ marginRight: 8 }} /> : null}
                        <Text style={{ color: COLORS.muted, fontSize: 15 }}>翻訳しています…</Text>
                    </View>
                ) : state.error ? (
                    <Text selectable style={{ color: COLORS.danger, fontSize: 14 }}>{state.error}</Text>
                ) : result ? (
                    <View>
                        <Text selectable style={{ color: COLORS.text, fontSize: 17, lineHeight: 25 }}>{result.text}</Text>
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
                            <Text style={{ flex: 1, color: COLORS.muted, fontSize: 12 }}>
                                {result.sourceLanguage ? `${result.sourceLanguage}から` : ""}{languageLabel(current, service)}に翻訳しました（{result.service}）
                            </Text>
                            {h(Pressable, { onPress: () => setCopied(copyToClipboard(result.text) !== null), hitSlop: 8 },
                                <Text style={{ color: COLORS.accent, fontSize: 14, fontWeight: "600", marginLeft: 8 }}>{copied ? "コピーしました" : "コピー"}</Text>)}
                        </View>
                    </View>
                ) : null}
            </View>
            {result?.notice ? <Text style={{ color: COLORS.accent, fontSize: 13, marginTop: 8, marginLeft: 2 }}>{result.notice}</Text> : null}

            <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "700", marginTop: 14, marginBottom: 6, marginLeft: 2 }}>ほかの言語に訳す（設定は変わりません）</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4 }}>
                {favoriteLanguages(service, false).slice(0, 6).map(o => h(Button, { key: o.value, label: o.label, primary: o.value === current, disabled: state.busy, onPress: () => setTarget(o.value) }))}
            </View>

            {props.showOriginal ? (
                <View>
                    <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "700", marginTop: 14, marginBottom: 6, marginLeft: 2 }}>元のメッセージ</Text>
                    <View style={{ padding: 12, borderRadius: 12, borderLeftWidth: 3, borderLeftColor: COLORS.border, backgroundColor: COLORS.card }}>
                        <Text selectable style={{ color: COLORS.muted, fontSize: 14, lineHeight: 20 }}>{props.text}</Text>
                    </View>
                </View>
            ) : null}
        </View>
    );
}

// ---- 長押しのメニューから開く画面 ----

let shownText = "";
let session = 0;
let visible = false;
const listeners = new Set<() => void>();
function emit() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

/** メッセージの訳を Nexcord の画面で開く */
export function openTranslation(text: string) {
    if (!text.trim()) return showToast({ title: "訳す文がありません" });
    shownText = text;
    session++;
    visible = true;
    emit();
}

function closeTranslation() {
    visible = false;
    emit();
}

function TranslateLayer() {
    const React = getReact();
    const { Modal, View, Text, ScrollView, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        listeners.add(rerender);
        return () => { listeners.delete(rerender); };
    }, []);
    if (visible) Object.assign(COLORS, panelColors());
    return (
        <Modal visible={visible && !!shownText} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeTranslation}>
            {shownText ? (
                <View style={{ flex: 1, backgroundColor: COLORS.base }}>
                    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>
                        <View style={{ flex: 1 }}>
                            <Text style={{ color: COLORS.text, fontSize: 24, fontWeight: "800" }}>翻訳</Text>
                            <Text style={{ color: COLORS.muted, fontSize: 13 }}>Translate</Text>
                        </View>
                        {h(Pressable, { onPress: closeTranslation, hitSlop: 12, accessibilityRole: "button", style: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: COLORS.card } },
                            <Text style={{ color: COLORS.accent, fontSize: 15, fontWeight: "700" }}>閉じる</Text>)}
                    </View>
                    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
                        {h(TranslationView, { key: session, text: shownText, kind: "received", showOriginal: true })}
                    </ScrollView>
                </View>
            ) : null}
        </Modal>
    );
}

// ---- プラグインのページ：文を訳す ----

function TranslatePage() {
    const React = getReact();
    const { View, Text, TextInput } = getReactNative();
    const [input, setInput] = React.useState("");
    const [job, setJob] = React.useState<{ text: string; kind: "received" | "sent"; id: number; } | null>(null);
    const s = settings.store;
    const service = s.service as Service;
    const text = input.trim();
    return (
        <View style={{ padding: 16 }}>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>文を翻訳する</Text>
            <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 4 }}>
                {SERVICE_LABELS[service] ?? service}で訳します。受信：{languageLabel(s.receivedInput, service)} → {languageLabel(s.receivedOutput, service)}、
                送信：{languageLabel(s.sentInput, service)} → {languageLabel(s.sentOutput, service)}
            </Text>
            {TextInput ? <TextInput
                value={input}
                onChangeText={setInput}
                multiline
                placeholder="訳したい文"
                placeholderTextColor={COLORS.muted}
                style={{ color: COLORS.text, fontSize: 15, minHeight: 70, maxHeight: 160, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.base }}
            /> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 6, marginHorizontal: -4 }}>
                <Button primary label="受信の設定で訳す" disabled={!text} onPress={() => setJob({ text, kind: "received", id: Date.now() })} />
                <Button label="送信の設定で訳す" disabled={!text} onPress={() => setJob({ text, kind: "sent", id: Date.now() })} />
            </View>
            {job ? <View style={{ marginTop: 10 }}>{h(TranslationView, { key: job.id, text: job.text, kind: job.kind })}</View> : null}
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 10 }}>
                {actionSheetState.found
                    ? `メッセージを長押ししたときのメニューにも「翻訳」が出ます（${actionSheetState.method}）。`
                    : "メッセージを長押ししたときのメニューは、まだ見つかっていません。メッセージを一度長押しすると見つかることがあります。"}
            </Text>
        </View>
    );
}

// ---- 送るメッセージの自動翻訳（Windows 版の onBeforeMessageSend） ----

const AUTO_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("翻訳の返事が来ませんでした（時間切れ）")), ms);
        promise.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
    });
}

/** 送る前にメッセージを訳す。失敗したら、Windows 版と同じくそのまま送る */
export async function translateOutgoing(message: { content: string; }) {
    if (settings.store.showAutoTranslateTooltip) showToast({ title: "自動翻訳がオンです", body: "メッセージを翻訳してから送ります" });
    try {
        const result = await withTimeout(translate("sent", message.content), AUTO_TIMEOUT_MS);
        if (result.text) message.content = result.text;
        translateState.autoTranslated++;
        if (result.notice) showToast({ title: "翻訳", body: result.notice });
    } catch (err) {
        showToast({ title: "翻訳できなかったので、そのまま送ります", body: err instanceof Error ? err.message : String(err) });
    }
}

let running = false;
let offs: (() => void)[] = [];

function installAutoTranslate() {
    translateState.autoTranslate = "Discord の送信を待っています";
    offs.push(waitFor(byProps("sendMessage", "editMessage"), actions => {
        if (!running) return;
        try {
            offs.push(instead(actions, "sendMessage", (args, original) => {
                const message = args[1];
                if (!settings.store.autoTranslate || !message || typeof message.content !== "string" || !message.content) return original(...args);
                return translateOutgoing(message).then(() => original(...args));
            }));
            translateState.autoTranslate = "組み込み済み";
        } catch (err) {
            translateState.autoTranslate = "組み込めず";
            log("error", "Translate：送るメッセージの自動翻訳を組み込めませんでした", err);
        }
    }));
}

export default definePlugin({
    name: "Translate",
    description: "Google翻訳、DeepL、Kagiでメッセージを翻訳します",
    note: "Windows 版はメッセージの下に訳を出します。iOS 版は、メッセージを長押ししたときのメニューの「翻訳」から、Nexcord の画面に訳を出します。このページでも文を訳せます。Windows 版の入力欄の翻訳ボタンはないので、自動翻訳は設定で切り替えます。Google 翻訳は、Windows 版の Translate+ と同じ、API キーの要らない入口を使います。Translate+ の創作言語（トキポナなど）には対応していません。",
    settings,
    Page: TranslatePage,
    start() {
        running = true;
        try {
            offs.push(addMessageAction({
                id: "translate",
                label: "翻訳",
                icon: ["LanguageIcon", "TranslateIcon", "ic_locale_24px"],
                filter: message => !!messageContentOf(message).trim(),
                onPress: message => openTranslation(messageContentOf(message))
            }));
            offs.push(addOverlayLayer("Translate", TranslateLayer));
            installAutoTranslate();
            translateState.status = "動いている";
        } catch (err) {
            translateState.status = `始められませんでした（${String(err)}）`;
        }
    },
    stop() {
        running = false;
        for (const off of offs.splice(0)) {
            try { off(); } catch { }
        }
        offs = [];
        visible = false;
        shownText = "";
        translateState.status = "止まっている";
        translateState.autoTranslate = "使っていない";
    }
});

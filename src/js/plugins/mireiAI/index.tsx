/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/mireiAI.desktop（Mirei AI for Nexcord）の移植。
 * 未読の要約・3 行まとめ・返信の下書き・翻訳・解説・質問。自分で用意した AI サービスの無料枠を、設定した順に使う。
 * Windows 版のチャット欄のボタン・メッセージの右クリックメニュー・/mirei コマンドは、iOS 版ではまだない。
 * 代わりに Nexcord の設定の「Mirei AI」の画面から使う（いま開いているチャンネルが相手）。
 */

import { definePlugin } from "../../api/plugins";
import { copyToClipboard } from "../../native/modules";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { currentChannel, type MireiAnswer, type MireiTask, runMirei } from "./api";
import { settings } from "./settings";

function Button(props: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean; }) {
    const { Pressable, Text, View } = getReactNative();
    return h(Pressable, { onPress: props.disabled ? undefined : props.onPress, style: { flexGrow: 1, flexBasis: "45%", margin: 4 } },
        <View style={{
            paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, alignItems: "center",
            backgroundColor: props.primary ? COLORS.accent : "transparent", borderWidth: 1, borderColor: props.primary ? COLORS.accent : COLORS.border,
            opacity: props.disabled ? 0.5 : 1
        }}>
            <Text style={{ color: props.primary ? "#ffffff" : COLORS.text, fontSize: 15, fontWeight: "600" }}>{props.label}</Text>
        </View>
    );
}

/** Mirei AI の画面（プラグインのページに出る） */
function MireiPage() {
    const React = getReact();
    const { View, Text, TextInput, ActivityIndicator } = getReactNative();
    const [input, setInput] = React.useState("");
    const [busy, setBusy] = React.useState<string | null>(null);
    const [answer, setAnswer] = React.useState<MireiAnswer | null>(null);
    const [error, setError] = React.useState<string | null>(null);
    const [copied, setCopied] = React.useState(false);
    const channel = currentChannel();

    const run = (label: string, task: MireiTask) => {
        if (busy) return;
        setBusy(label);
        setError(null);
        setAnswer(null);
        setCopied(false);
        runMirei(task, channel?.id)
            .then(setAnswer)
            .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
            .finally(() => setBusy(null));
    };
    const text = input.trim();

    return (
        <View style={{ padding: 12 }}>
            <Text style={{ color: COLORS.muted, fontSize: 13, marginBottom: 8, marginLeft: 4 }}>
                {channel ? `相手のチャンネル：${channel.guildId ? "#" : ""}${channel.name}` : "チャンネルを開いてから、ここに戻ってきてください"}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                <Button label="未読を要約" primary disabled={!!busy || !channel} onPress={() => run("未読を要約", { kind: "unread" })} />
                <Button label="3 行でまとめる" disabled={!!busy || !channel} onPress={() => run("3 行でまとめる", { kind: "threeLines" })} />
            </View>

            {TextInput ? <TextInput
                value={input}
                onChangeText={setInput}
                multiline
                placeholder="質問・翻訳や解説したい文・返信の希望を入れる"
                placeholderTextColor={COLORS.muted}
                style={{ color: COLORS.text, fontSize: 15, minHeight: 70, marginTop: 10, marginHorizontal: 4, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border }}
            /> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 6 }}>
                <Button label="質問する" disabled={!!busy || !text} onPress={() => run("質問する", { kind: "ask", question: text })} />
                <Button label="返信の下書き" disabled={!!busy || !channel} onPress={() => run("返信の下書き", { kind: "draft", instruction: text })} />
                <Button label="翻訳" disabled={!!busy || !text} onPress={() => run("翻訳", { kind: "translate", text })} />
                <Button label="解説" disabled={!!busy || !text} onPress={() => run("解説", { kind: "explain", text })} />
            </View>

            {busy ? (
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: 14, marginLeft: 4 }}>
                    {ActivityIndicator ? <ActivityIndicator color={COLORS.accent} /> : null}
                    <Text style={{ color: COLORS.muted, marginLeft: 8 }}>Mirei が考えています（{busy}）</Text>
                </View>
            ) : null}
            {error ? <Text style={{ color: COLORS.danger, fontSize: 14, marginTop: 14, marginLeft: 4 }}>{error}</Text> : null}
            {answer ? (
                <View style={{ marginTop: 14, marginHorizontal: 4, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border }}>
                    <Text selectable style={{ color: COLORS.text, fontSize: 15, lineHeight: 22 }}>{answer.text}</Text>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
                        <Text style={{ color: COLORS.muted, fontSize: 12 }}>{answer.provider} で作りました</Text>
                        {h(getReactNative().Pressable, { onPress: () => setCopied(copyToClipboard(answer.text) === null ? false : true), hitSlop: 8 },
                            <Text style={{ color: COLORS.accent, fontSize: 14 }}>{copied ? "コピーしました" : "コピー"}</Text>)}
                    </View>
                </View>
            ) : null}
        </View>
    );
}

export default definePlugin({
    name: "MireiAI",
    description: "Mirei AI for Nexcord。未読の要約・3 行まとめ・返信の下書き・翻訳・解説を、自分で用意した AI サービスの無料枠で行います",
    note: "Windows 版のチャット欄のボタン・メッセージのメニュー・/mirei コマンドはまだありません。この画面から、いま開いているチャンネルを相手に使います。API キーはこの iPhone の中にだけ保存します",
    settings,
    Page: MireiPage
});

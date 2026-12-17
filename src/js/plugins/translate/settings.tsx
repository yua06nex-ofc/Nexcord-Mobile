/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/translate/settings.tsx と TranslateModal.tsx（Vencord, GPL-3.0-or-later）の移植。
 * Windows 版は翻訳する言語をモーダル（TranslateModal）で選ぶ。iOS 版は設定の中に言語を選ぶ欄を置く。
 */

import { definePluginSettings } from "../../api/options";
import { getSettings } from "../../api/settings";
import { showNativeAlert } from "../../native/modules";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { favoriteLanguages, languageLabel, languageOptions, searchLanguages, SERVICE_LABELS, type Service } from "./languages";

/** 保存されている翻訳サービス（設定の定義の中から読むため、settings を通さずに読む） */
function savedService() {
    const value = getSettings().plugins.Translate?.service;
    return typeof value === "string" ? value : "google";
}

const isSecret = (value: string) => !value || (value.length <= 512 && !/[\r\n\0]/.test(value)) || "改行などを含まない形で貼ってください。";

export const settings = definePluginSettings({
    receivedInput: { type: "string", label: "受信メッセージの翻訳元の言語", default: "auto", hidden: true },
    receivedOutput: { type: "string", label: "受信メッセージの翻訳先の言語", default: "ja", hidden: true },
    sentInput: { type: "string", label: "自分のメッセージの翻訳元の言語", default: "auto", hidden: true },
    sentOutput: { type: "string", label: "自分のメッセージの翻訳先の言語", default: "en", hidden: true },
    service: {
        type: "select",
        label: "翻訳サービス",
        description: "変えると、翻訳する言語は初めの値に戻ります。",
        options: [
            { label: "Google翻訳", value: "google" },
            { label: "DeepL Free（APIキーが必要）", value: "deepl" },
            { label: "DeepL Pro（APIキーが必要）", value: "deepl-pro" },
            { label: "Kagi Translate（APIキーが必要）", value: "kagi" }
        ],
        default: "google",
        onChange: () => resetLanguageDefaults()
    },
    deeplApiKey: {
        type: "string",
        label: "DeepLのAPIキー",
        description: "deepl.com/your-account で取得します。DeepL を選んだときだけ使います。",
        default: "",
        secret: true,
        isValid: isSecret,
        disabled: () => savedService() !== "deepl" && savedService() !== "deepl-pro"
    },
    kagiSession: {
        type: "string",
        label: "Kagiのセッショントークン",
        description: "kagi.com/settings?p=user_details で取得します。Kagi を選んだときだけ使います。",
        default: "",
        secret: true,
        isValid: isSecret,
        disabled: () => savedService() !== "kagi"
    },
    autoTranslate: {
        type: "boolean",
        label: "送信前に自分のメッセージを自動で翻訳する",
        description: "下の「自分のメッセージの翻訳先の言語」に翻訳してから送ります。",
        default: false,
        onChange: (value: boolean) => { if (value) confirmAutoTranslate(); }
    },
    showAutoTranslateTooltip: {
        type: "boolean",
        label: "自動で翻訳したときに、画面の上の帯で知らせる",
        description: "Windows 版の、入力欄のボタンのツールチップにあたります。",
        default: true
    },
    manageTranslateSettings: { type: "component", label: "翻訳する言語", component: () => h(LanguageSettings, null) },
    /** 自動翻訳の案内を「次から表示しない」にしたか（Windows 版の dismissedAutoTranslateAlert） */
    dismissedAutoTranslateAlert: { type: "boolean", label: "自動翻訳の案内を表示しない", default: false, hidden: true }
});

export type LanguageKey = "receivedInput" | "receivedOutput" | "sentInput" | "sentOutput";

/** サービスを変えたとき、言語を初めの値に戻す（Windows 版と同じ。DeepL は言語のコードの形が違うため） */
export function resetLanguageDefaults() {
    const service = settings.store.service;
    const auto = service === "google" || service === "kagi";
    settings.store.receivedInput = auto ? "auto" : "";
    settings.store.receivedOutput = auto ? "en" : "en-us";
    settings.store.sentInput = auto ? "auto" : "";
    settings.store.sentOutput = auto ? "en" : "en-us";
}

/** 自動翻訳をオンにしたときの案内（Windows 版の AutoTranslateConfirmModal） */
function confirmAutoTranslate() {
    if (settings.store.dismissedAutoTranslateAlert) return;
    try {
        showNativeAlert(
            "自動翻訳をオンにしました",
            "送るメッセージは、すべて送る前に翻訳されます。",
            ["わかりました", "自動翻訳をオフにする", "次から表示しない"],
            index => {
                if (index === 1) settings.store.autoTranslate = false;
                if (index === 2) settings.store.dismissedAutoTranslateAlert = true;
            }
        );
    } catch { }
}

/** 言語を 1 つ選ぶ欄（Windows 版の SearchableSelect の代わり） */
function LanguagePicker(props: { settingKey: LanguageKey; title: string; includeAuto: boolean; last?: boolean; }) {
    const React = getReact();
    const { View, Text, Pressable, TextInput } = getReactNative();
    const [open, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState("");
    const service = settings.store.service as Service;
    const value = settings.store[props.settingKey];
    const pick = (code: string) => {
        settings.store[props.settingKey] = code;
        setOpen(false);
        setQuery("");
    };
    const chip = (code: string, label: string) => h(Pressable, { key: code || "auto", onPress: () => pick(code) },
        <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 6, marginBottom: 6, borderWidth: 1, borderColor: code === value ? COLORS.accent : COLORS.border, backgroundColor: code === value ? COLORS.accent : "transparent" }}>
            <Text style={{ color: code === value ? "#ffffff" : COLORS.text, fontSize: 14 }}>{label}</Text>
        </View>);
    const results = open && query.trim() ? searchLanguages(languageOptions(service, props.includeAuto), query).slice(0, 40) : [];
    return (
        <View style={{ paddingVertical: 10, borderBottomWidth: props.last ? 0 : 1, borderBottomColor: COLORS.border }}>
            {h(Pressable, { onPress: () => setOpen(!open), accessibilityRole: "button" },
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={{ color: COLORS.text, fontSize: 15 }}>{props.title}</Text>
                        <Text style={{ color: COLORS.accent, fontSize: 14, marginTop: 2 }}>{languageLabel(value, service)}</Text>
                    </View>
                    <Text style={{ color: COLORS.muted, fontSize: 14 }}>{open ? "閉じる" : "変える"}</Text>
                </View>)}
            {open ? (
                <View style={{ marginTop: 8 }}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                        {favoriteLanguages(service, props.includeAuto).map(o => chip(o.value, o.label))}
                    </View>
                    {TextInput ? <TextInput
                        value={query}
                        onChangeText={setQuery}
                        placeholder="ほかの言語を探す（日本語・英語の名前、コード）"
                        placeholderTextColor={COLORS.muted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={{ color: COLORS.text, fontSize: 14, marginTop: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border }}
                    /> : null}
                    {results.map(o => h(Pressable, { key: o.value || "auto", onPress: () => pick(o.value) },
                        <View style={{ flexDirection: "row", paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
                            <Text style={{ flex: 1, color: o.value === value ? COLORS.accent : COLORS.text, fontSize: 15 }}>{o.label}</Text>
                            <Text style={{ color: COLORS.muted, fontSize: 12 }}>{o.english}</Text>
                        </View>))}
                    {query.trim() && !results.length ? <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 8 }}>見つかりません。</Text> : null}
                </View>
            ) : null}
        </View>
    );
}

/** 翻訳する言語の 4 つの欄（Windows 版の TranslateModal） */
export function LanguageSettings() {
    const { View, Text } = getReactNative();
    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>翻訳する言語</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>いまの翻訳サービス（{SERVICE_LABELS[settings.store.service as Service] ?? settings.store.service}）で使える言語から選びます。</Text>
            <LanguagePicker settingKey="receivedInput" title="受信メッセージの翻訳元の言語" includeAuto />
            <LanguagePicker settingKey="receivedOutput" title="受信メッセージの翻訳先の言語" includeAuto={false} />
            <LanguagePicker settingKey="sentInput" title="自分のメッセージの翻訳元の言語" includeAuto />
            <LanguagePicker settingKey="sentOutput" title="自分のメッセージの翻訳先の言語" includeAuto={false} last />
        </View>
    );
}

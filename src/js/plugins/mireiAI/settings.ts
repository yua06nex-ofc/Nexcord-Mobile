/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/mireiAI.desktop/settings.ts の移植。
 */

import { definePluginSettings } from "../../api/options";

export const PROVIDERS = ["nvidia", "gemini", "groq", "openrouter"] as const;
export type Provider = typeof PROVIDERS[number];

export const PROVIDER_LABELS: Record<Provider, string> = {
    nvidia: "NVIDIA Build",
    gemini: "Google Gemini",
    groq: "Groq",
    openrouter: "OpenRouter"
};

/** 用途ごとに先に使うサービス（Mirei AI の設計の表のとおり） */
export const AUTO_ORDER: Record<"chat" | "long" | "translate" | "vision", Provider[]> = {
    // 会話・下書き：NVIDIA（kimi-k3.1-pro）→ Groq（gpt-oss-120b）→ Gemini（Windows 版と同じモデル）
    chat: ["nvidia", "groq", "gemini", "openrouter"],
    // 長文の要約・解説：Gemini（100 万トークン）→ NVIDIA
    long: ["gemini", "nvidia", "groq", "openrouter"],
    // 翻訳：Gemini → NVIDIA → Groq
    translate: ["gemini", "nvidia", "groq", "openrouter"],
    // 画像：Gemini（ふだんのモデルで画像も読める）→ OpenRouter → NVIDIA → Groq
    vision: ["gemini", "openrouter", "nvidia", "groq"]
};

/** 実際に使う順番。おまかせのときは用途の順番を先に、決めた順番を後ろに足す（重なりは外す） */
export function providerOrderFor(use: keyof typeof AUTO_ORDER, routing: string, order: string): Provider[] {
    const own = parseOrder(order);
    if (routing !== "auto") return own;
    const merged = [...AUTO_ORDER[use], ...own];
    return merged.filter((p, i) => merged.indexOf(p) === i);
}

export function parseOrder(value: string): Provider[] {
    const ids = value.split(/[\s,>]+/).map(s => s.toLowerCase()).filter(Boolean);
    return ids.filter((id, i): id is Provider => (PROVIDERS as readonly string[]).includes(id) && ids.indexOf(id) === i);
}

export const settings = definePluginSettings({
    routing: {
        type: "select",
        label: "AI サービスの選び方",
        description: "おまかせ：翻訳と要約は Gemini、会話と下書きは NVIDIA を先に使います（キーがあるものだけ）。決めた順番：下の順番どおりに使います",
        options: [
            { label: "用途に合わせておまかせ", value: "auto" },
            { label: "決めた順番", value: "order" }
        ],
        default: "auto"
    },
    providerOrder: {
        type: "string",
        label: "使う AI サービスの順番",
        description: "カンマで区切って並べる。うまくいかない・上限に達したときは次のものを使う（nvidia, gemini, groq, openrouter）。おまかせのときは、最後の予備の順番になります",
        default: "nvidia, gemini, groq, openrouter"
    },
    nvidiaKey: { type: "string", secret: true, label: "NVIDIA Build の API キー", description: "無料の枠は、開発やお試し向けです", default: "" },
    nvidiaModel: { type: "string", label: "NVIDIA Build のモデル", default: "moonshotai/kimi-k3.1-pro" },
    nvidiaVisionModel: { type: "string", label: "NVIDIA Build の画像を読むモデル", description: "画像を読むときに使うモデル。空なら上のモデルを使います（画像を読めないモデルだと、次のサービスに回します）", default: "" },
    geminiKey: { type: "string", secret: true, label: "Google Gemini の API キー", description: "AI Studio で作るキー。無料の枠では、送った内容が Google の製品の改善に使われることがあります", default: "" },
    geminiModel: { type: "string", label: "Google Gemini のモデル", default: "gemini-3.8-flash" },
    geminiVisionModel: { type: "string", label: "Google Gemini の画像を読むモデル", description: "空なら上のモデルを使います（Gemini はふだんのモデルで画像も読めます）", default: "" },
    groqKey: { type: "string", secret: true, label: "Groq の API キー", default: "" },
    groqModel: { type: "string", label: "Groq のモデル", description: "なくなったモデルのときは、使えるモデルに自動で変えます", default: "openai/gpt-oss-120b" },
    groqVisionModel: { type: "string", label: "Groq の画像を読むモデル", description: "画像を読むときに使うモデル。空なら上のモデルを使います（画像を読めないモデルだと、次のサービスに回します）", default: "" },
    openrouterKey: { type: "string", secret: true, label: "OpenRouter の API キー", default: "" },
    openrouterModel: { type: "string", label: "OpenRouter のモデル", default: "openrouter/free" },
    openrouterVisionModel: { type: "string", label: "OpenRouter の画像を読むモデル", description: "画像を読むときに使うモデル。空なら上のモデルを使います（画像を読めないモデルだと、次のサービスに回します）", default: "" },
    showBanner: {
        type: "boolean",
        label: "チャット欄に Mirei AI のバーを出す",
        description: "入力欄の中（文字の欄のすぐ下）に、Windows 版と同じ「未読を要約・3行でまとめる・返信を下書き・質問する」のバーを出します。入力欄の中に入れられない版では、入力欄の上に浮かべます。表示がおかしいときはオフにしてください",
        default: true
    },
    showChatButton: {
        type: "boolean",
        label: "チャット欄に Mirei のボタンを出す",
        description: "入力欄の右上に浮かぶ雲のボタン。押すと Mirei のバーが開きます。右へはらうと画面の端にしまえます",
        default: true
    },
    allowDMs: {
        type: "boolean",
        label: "DM とグループ DM も読む",
        description: "ほかの人のメッセージが外の AI サービスに送られます",
        default: false
    },
    summaryCount: { type: "number", label: "要約や下書きで読むメッセージの数", min: 10, max: 150, default: 50 },
    translateTo: {
        type: "select",
        label: "翻訳する言葉",
        options: [
            { label: "日本語", value: "Japanese" },
            { label: "English", value: "English" },
            { label: "한국어", value: "Korean" },
            { label: "简体中文", value: "Simplified Chinese" }
        ],
        default: "Japanese"
    }
});

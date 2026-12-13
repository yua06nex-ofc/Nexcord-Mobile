/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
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

export function parseOrder(value: string): Provider[] {
    const ids = value.split(/[\s,>]+/).map(s => s.toLowerCase()).filter(Boolean);
    return ids.filter((id, i): id is Provider => (PROVIDERS as readonly string[]).includes(id) && ids.indexOf(id) === i);
}

export const settings = definePluginSettings({
    providerOrder: {
        type: "string",
        label: "使う AI サービスの順番",
        description: "カンマで区切って並べる。うまくいかない・上限に達したときは次のものを使う（nvidia, gemini, groq, openrouter）",
        default: "nvidia, gemini, groq, openrouter"
    },
    nvidiaKey: { type: "string", secret: true, label: "NVIDIA Build の API キー", description: "無料の枠は、開発やお試し向けです", default: "" },
    nvidiaModel: { type: "string", label: "NVIDIA Build のモデル", default: "moonshotai/kimi-k3.1-pro" },
    geminiKey: { type: "string", secret: true, label: "Google Gemini の API キー", description: "AI Studio で作るキー。無料の枠では、送った内容が Google の製品の改善に使われることがあります", default: "" },
    geminiModel: { type: "string", label: "Google Gemini のモデル", default: "gemini-3.8-flash" },
    groqKey: { type: "string", secret: true, label: "Groq の API キー", default: "" },
    groqModel: { type: "string", label: "Groq のモデル", default: "openai/gpt-oss-120b" },
    openrouterKey: { type: "string", secret: true, label: "OpenRouter の API キー", default: "" },
    openrouterModel: { type: "string", label: "OpenRouter のモデル", default: "openrouter/free" },
    showChatButton: {
        type: "boolean",
        label: "チャット欄に Mirei のボタンを出す",
        description: "入力欄の右上に浮かぶ雲のボタン。押すと Mirei のバーが開きます",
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

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// チャットの画面の細かい配置を整える（テーマや写真に関係なく、いつも行う）。
// - 「●● が入力中」の表示：入力欄のすぐ上にくっついて、入力欄の一部のように見えた（v0.0.44 の実機）。
//   見た目を少し上へずらしてすき間をあけ、角を丸めて、入力欄とは別の札に見せる。
// 元の形は診断の「チャットの配置」の行に出る（形が違う版では何もしない）。

import { log } from "../logger";
import { isProxyLike, nameOf, waitForFilePath } from "../metro";
import { getReact } from "./react";
import { wrapExports } from "./wrapPart";

const TYPING_PATH = "modules/chat/native/TypingIndicator.tsx";
/** 入力欄とのすき間 */
export const TYPING_GAP = 10;
const TYPING_RADIUS = 14;

export const chatLayoutState = {
    typing: [] as string[],
    typingShape: "",
    typingSpaced: 0
};

interface ElementLike { type: unknown; props: Record<string, any>; }
function isElementLike(value: unknown): value is ElementLike {
    return !!value && typeof value === "object" && "type" in value && "props" in value && !!(value as any).props && typeof (value as any).props === "object";
}

function typeLabel(type: unknown) {
    if (typeof type === "string") return type;
    return nameOf(type) ?? (typeof type === "function" ? "無名" : String((type as any)?.$$typeof?.description ?? typeof type));
}

/** 箱（View・Animated.View・ネイティブの箱）か */
function isBox(type: unknown) {
    return typeof type === "string" || /View/.test(typeLabel(type));
}

/** 入力中の表示の箱に、入力欄とのすき間と丸い角を足した写しを返す。箱でなければそのまま */
export function spaceTyping(out: unknown): unknown {
    if (!isElementLike(out) || !isBox(out.type)) return out;
    const React = getReact() as { cloneElement?: (...args: any[]) => unknown; };
    if (typeof React.cloneElement !== "function") return out;
    chatLayoutState.typingSpaced++;
    // 入力中の表示は、入力欄の上に位置を決めて重ねてある版があり、下の余白（marginBottom）では動かなかった（v0.0.47 の実機）。
    // 見た目だけを上へずらす（並びの中にあっても、位置を決めてあっても効く）
    return React.cloneElement(out, { style: [out.props.style, { transform: [{ translateY: -TYPING_GAP }], borderRadius: TYPING_RADIUS }] });
}

function describe(out: unknown) {
    if (!isElementLike(out)) return out == null ? "なし" : typeof out;
    const style = out.props.style;
    const flat = Array.isArray(style) ? Object.assign({}, ...style.flat(3).filter(s => s && typeof s === "object")) : style && typeof style === "object" ? style : {};
    return `${typeLabel(out.type)}{${Object.keys(flat).slice(0, 8).join(",")}}`;
}

let installed = false;
export function installChatLayout() {
    if (installed) return;
    installed = true;
    waitForFilePath(TYPING_PATH, exports => {
        if (!exports || typeof exports !== "object" || isProxyLike(exports)) return;
        try {
            chatLayoutState.typing = wrapExports(exports, /Typing/, out => {
                if (!chatLayoutState.typingShape) chatLayoutState.typingShape = describe(out).slice(0, 160);
                return spaceTyping(out);
            });
        } catch (err) {
            log("warn", "入力中の表示を整えられませんでした", err);
        }
    });
}

export function chatLayoutReport() {
    const typing = chatLayoutState.typing.length ? chatLayoutState.typing.join(", ") : "まだ見つからない";
    return `入力中の表示 ${typing}（元の形 ${chatLayoutState.typingShape || "まだ描いていない"}・すき間をあけた ${chatLayoutState.typingSpaced} 回）`;
}

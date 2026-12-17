/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/talkInReverse（Equicord, GPL-3.0-or-later, by Tolgchu）の移植。
 * Windows 版は入力欄のボタンで切り替えるが、iOS 版はこのプラグインの入り切りで切り替える。
 * Windows 版は 1 文字ずつ（UTF-16 の単位で）逆にするため、絵文字が壊れることがある。
 * iOS 版は見た目の 1 文字（肌の色や家族の絵文字、国旗、濁点など）をまとまりのまま逆にし、
 * メンション・カスタム絵文字・リンクのように、逆にすると働かなくなるものは中身を逆にしない。
 */

import { addPreSendListener } from "../../api/messageEvents";
import { definePlugin } from "../../api/plugins";

/** 逆にすると壊れるもの：<@id> <#id> <:name:id> <t:123:R> </cmd:id> などと、リンク */
const KEEP_RE = /<(?:@[!&]?\d+|#\d+|a?:\w+:\d+|t:-?\d+(?::[a-zA-Z])?|\/[^\s:>]+(?: [^\s:>]+)*:\d+|id:\w+)>|https?:\/\/[^\s<]+/;

const ZWJ = 0x200d;

/** 前の文字にくっつく文字（結合文字・異体字セレクタ・肌の色・タグ・囲み記号など） */
function isExtender(code: number) {
    return (code >= 0x0300 && code <= 0x036f)
        || (code >= 0x1ab0 && code <= 0x1aff)
        || (code >= 0x1dc0 && code <= 0x1dff)
        || (code >= 0x20d0 && code <= 0x20ff)
        || (code >= 0xfe00 && code <= 0xfe0f)
        || (code >= 0xfe20 && code <= 0xfe2f)
        || code === 0x3099 || code === 0x309a
        || (code >= 0x1f3fb && code <= 0x1f3ff)
        || (code >= 0xe0020 && code <= 0xe007f)
        || (code >= 0xe0100 && code <= 0xe01ef);
}

const isRegionalIndicator = (code: number) => code >= 0x1f1e6 && code <= 0x1f1ff;

/**
 * 見た目の 1 文字ずつに分ける。
 * Hermes には Intl.Segmenter がないことがあるので、主な決まりだけを自前で持つ（useSegmenter はテスト用）。
 */
export function graphemes(text: string, useSegmenter = true): string[] {
    const Segmenter = !useSegmenter ? undefined : (globalThis as { Intl?: { Segmenter?: new (locale?: string, options?: { granularity: string; }) => { segment(text: string): Iterable<{ segment: string; }>; }; }; }).Intl?.Segmenter;
    if (typeof Segmenter === "function") {
        try {
            return Array.from(new Segmenter(undefined, { granularity: "grapheme" }).segment(text), s => s.segment);
        } catch { }
    }

    const out: string[] = [];
    let joinNext = false;
    let regionalOpen = false;
    for (const char of Array.from(text)) {
        const code = char.codePointAt(0)!;
        const last = out.length - 1;
        if (last >= 0 && (joinNext || code === ZWJ || isExtender(code))) {
            out[last] += char;
            joinNext = code === ZWJ;
            continue;
        }
        if (last >= 0 && isRegionalIndicator(code) && regionalOpen) {
            out[last] += char;
            regionalOpen = false;
            continue;
        }
        out.push(char);
        joinNext = false;
        regionalOpen = isRegionalIndicator(code);
    }
    return out;
}

/** 文字の順を逆にする（絵文字などのまとまりと、メンション・リンクは壊さない） */
export function reverseText(text: string) {
    const units: string[] = [];
    const re = new RegExp(KEEP_RE.source, "g");
    let at = 0;
    for (let match = re.exec(text); match; match = re.exec(text)) {
        units.push(...graphemes(text.slice(at, match.index)));
        units.push(match[0]);
        at = match.index + match[0].length;
    }
    units.push(...graphemes(text.slice(at)));
    return units.reverse().join("");
}

/** 診断に出す様子 */
export const talkInReverseState = { status: "止まっている", reversed: 0 };

let off: (() => void) | undefined;

export default definePlugin({
    name: "TalkInReverse",
    description: "送信前にメッセージの文字を逆順にします。",
    note: "Windows 版の入力欄のボタンはありません。このプラグインのスイッチで入り切りします。絵文字・メンション・リンクは壊さずに並びだけを逆にします",
    start() {
        off?.();
        off = addPreSendListener((_, msg) => {
            if (!msg.content) return;
            msg.content = reverseText(msg.content);
            talkInReverseState.reversed++;
        });
        talkInReverseState.status = "動いている";
    },
    stop() {
        off?.();
        off = undefined;
        talkInReverseState.status = "止まっている";
    }
});

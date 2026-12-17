/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/messageLatency（Vencord, GPL-3.0-or-later）の、遅れの計算。
 */

const DISCORD_EPOCH = 1420070400000;
/** 古い Android 版の Discord は、nonce が 17 日ほどずれる */
const DISCORD_KT_DELAY = 1471228928;
const DAY = 86400000;
/** これより大きい遅れは、相手の時計のずれとみなす（2 分） */
const TROLL_LIMIT = 2 * 60 * 1000;
/** 2^22（ID の下位 22 ビットは時刻ではない） */
const SHIFT = 4194304;

/**
 * Discord の ID（スノーフレーク）が作られた時刻（ミリ秒）。ID でなければ null。
 * 数が大きく Number では正しく割れないので、10 進の文字のまま 2^22 で割る。
 */
export function snowflakeTimestamp(id: unknown): number | null {
    if (typeof id !== "string" || !/^\d{1,20}$/.test(id)) return null;
    let quotient = 0, remainder = 0;
    for (const digit of id) {
        remainder = remainder * 10 + (digit.charCodeAt(0) - 48);
        const q = Math.floor(remainder / SHIFT);
        remainder -= q * SHIFT;
        quotient = quotient * 10 + q;
    }
    return quotient + DISCORD_EPOCH;
}

/** 遅れの長さを日本語にする（例：「2分 5秒」） */
export function deltaText(delta: number, showMillis: boolean): string {
    const parts: [number, string][] = [
        [Math.floor(delta / DAY), "日"],
        [Math.floor(delta / 3600000 % 24), "時間"],
        [Math.floor(delta / 60000 % 60), "分"],
        [Math.floor(delta / 1000 % 60), "秒"],
        [Math.floor(delta % 1000), "ミリ秒"]
    ];
    const text = parts.filter(([value, unit]) => value > 0 && (showMillis || unit !== "ミリ秒")).map(([value, unit]) => `${value}${unit}`).join(" ");
    return text || "0秒";
}

export type Fill = "status-danger" | "status-warning" | "status-positive" | "text-muted";

export interface LatencyInput {
    id: unknown;
    nonce: unknown;
    isBot: boolean;
    isSelf: boolean;
}

export interface LatencyOptions {
    /** 目印を出す遅れ（秒） */
    latency: number;
    detectDiscordKotlin: boolean;
    showMillis: boolean;
    ignoreSelf: boolean;
}

export interface LatencyData {
    /** 遅れの文字。古い Android 版だけが理由のときは null */
    delta: string | null;
    /** 相手の時計が進んでいる */
    ahead: boolean;
    fill: [Fill, Fill, Fill];
    isDiscordKotlin: boolean;
}

/** 目印を出すかと、その中身（Windows 版の latencyTooltipData と同じ決まり）。出さないときは null */
export function latencyData(message: LatencyInput, options: LatencyOptions): LatencyData | null {
    // Gateway から届いていない（nonce がない）、またはボット
    if (message.nonce == null || message.isBot) return null;
    if (options.ignoreSelf && message.isSelf) return null;

    const sent = snowflakeTimestamp(message.id), created = snowflakeTimestamp(message.nonce);
    if (sent === null || created === null) return null;

    let isDiscordKotlin = false;
    let delta = sent - created;
    if (!options.showMillis) delta = Math.round(delta / 1000) * 1000;

    // 古い Android 版は 17 日ほどずれるので、1 日の余裕を見て直す
    if (-delta >= DISCORD_KT_DELAY - DAY) {
        isDiscordKotlin = options.detectDiscordKotlin;
        delta += DISCORD_KT_DELAY;
    }

    // 相手の時計が進んでいるとき（遅れているときは分からない）
    const abs = Math.abs(delta);
    const ahead = abs !== delta;
    const latencyMillis = options.latency * 1000;
    const text = abs >= latencyMillis ? deltaText(abs, options.showMillis) : null;

    const fill: [Fill, Fill, Fill] = isDiscordKotlin
        ? ["status-positive", "status-positive", "text-muted"]
        : delta >= TROLL_LIMIT || ahead
            ? ["text-muted", "text-muted", "text-muted"]
            : delta >= latencyMillis * 2
                ? ["status-danger", "text-muted", "text-muted"]
                : ["status-warning", "status-warning", "text-muted"];

    return abs >= latencyMillis || isDiscordKotlin ? { delta: text, ahead, fill, isDiscordKotlin } : null;
}

/** 時刻の後ろに付ける目印の印 */
export const LATENCY_MARK = "⏱";

/** 時刻の後ろに付ける文字（Windows 版のツールチップの文を短くしたもの） */
export function latencyLabel(data: LatencyData): string {
    const kotlin = "古い Android 版かも";
    if (!data.delta) return `${LATENCY_MARK}${kotlin}`;
    const main = data.ahead ? `時計が${data.delta}進んでいます` : `${data.delta}遅れ`;
    return `${LATENCY_MARK}${main}${data.isDiscordKotlin ? `・${kotlin}` : ""}`;
}

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/callTimer（Vencord, GPL-3.0-or-later）の、時間の書式と通話の出入りの判定。
 * 画面や Discord の中身に頼らない部分だけをここに分けた（テストのため）。
 */

const JA_UNITS = { d: "日", h: "時間", m: "分", s: "秒" };

/**
 * 経った時間を文字にする（Windows 版 src/utils/text.ts の formatDurationMs と同じ並べ方）。
 * human が false なら「01:02:03」、true なら「1時間 2分 3秒」（単位は日本語にした）。
 */
export function formatDurationMs(ms: number, human = false, seconds = true) {
    const safe = Math.max(0, Number.isFinite(ms) ? ms : 0);
    const format = (n: number) => human ? String(n) : String(n).padStart(2, "0");
    const unit = (s: keyof typeof JA_UNITS) => human ? JA_UNITS[s] : "";
    const delim = human ? " " : ":";

    const d = Math.floor(safe / 86400000);
    const h = Math.floor((safe % 86400000) / 3600000);
    const m = Math.floor((safe % 3600000) / 60000);
    const s = Math.floor((safe % 60000) / 1000);

    let res = "";
    if (d) res += `${d}${unit("d")}${delim}`;
    if (h || res || !seconds) res += `${format(h)}${unit("h")}${delim}`;
    if (m || res || !human || !seconds) res += `${format(m)}${unit("m")}`;
    if (seconds && (m || res || !human)) res += delim;
    if (seconds) res += `${format(s)}${unit("s")}`;
    return res;
}

/** いま入っている通話 */
export interface CallState {
    channelId: string;
    guildId: string | null;
    /** 入った時刻（ミリ秒） */
    joinedAt: number;
}

export interface VoiceStateLike {
    userId?: string;
    channelId?: string | null;
    guildId?: string | null;
}

/**
 * 自分の音声の状態の変化から、次の通話の状態を決める（Windows 版の VOICE_STATE_UPDATES と同じ考え方）。
 * 別のチャンネルへ移ったら、その時刻から数え直す。抜けたら null。ミュートなどの変化はそのまま。
 */
export function applyVoiceStates(current: CallState | null, states: VoiceStateLike[], myId: string, now: number): CallState | null {
    let next = current;
    for (const state of states) {
        if (!state || state.userId !== myId) continue;
        const channelId = state.channelId ?? null;
        if (channelId === (next?.channelId ?? null)) continue;
        next = channelId ? { channelId, guildId: state.guildId ?? null, joinedAt: now } : null;
    }
    return next;
}

/**
 * Discord の音声の状態に入っている「つないだ時刻」（秒またはミリ秒）を、ミリ秒にする。
 * 読めない・未来の時刻なら null。
 */
export function connectedAtMs(value: unknown, now: number): number | null {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
    const ms = value < 1e12 ? value * 1000 : value;
    return ms > now + 60000 ? null : ms;
}

/**
 * Discord のストアから分かった「いまの音声チャンネル」で、通話の状態を合わせる。
 * 同じチャンネルなら入った時刻はそのまま。違えば knownJoinedAt（分かれば）か now から数える。
 */
export function syncCall(current: CallState | null, channelId: string | null, guildId: string | null, now: number, knownJoinedAt?: number | null): CallState | null {
    if (!channelId) return null;
    if (current?.channelId === channelId) return current;
    return { channelId, guildId, joinedAt: knownJoinedAt ?? now };
}

/** 札をずらせる範囲に収める */
export function clampPosition(x: number, y: number, width: number, height: number, screenWidth: number, screenHeight: number, margin = 8, top = 44, bottom = 90) {
    const maxX = Math.max(margin, screenWidth - width - margin);
    const maxY = Math.max(top, screenHeight - height - bottom);
    return { x: Math.min(maxX, Math.max(margin, x)), y: Math.min(maxY, Math.max(top, y)) };
}

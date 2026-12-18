/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 送信の記録。v0.0.37 の実機で「送信を押すとボタンが灰色になって固まり、送られずに戻る」と分かった
// （セーフモードなら送れる・Mirei AI を切っても直らない）。何が起きているかを診断に出すため、次を残す。
// - Discord の sendMessage が呼ばれたか、どう終わったか（かかった時間・エラー）
// - Discord の操作（Flux の dispatch）の種類。よく流れるものは省き、続いたものはまとめる
// - JS のエラー（ErrorUtils の全体の受け口）と、console.error・console.warn（約束の失敗の知らせを含む）
// Nexcord 自身のログ（[Nexcord] で始まる）は、ここには入れない。

import { describeDeep } from "../lib/describe";
import { byProps, waitFor } from "../metro";
import { before, instead } from "./patcher";

const MAX_ENTRIES = 60;
const entries: { at: number; text: string; count: number; }[] = [];

/** よく流れて、送信とは関係のない操作（記録すると大事なものが押し出される） */
const NOISY = /^(PRESENCE_UPDATES|PRESENCES_REPLACE|TYPING_START|TYPING_STOP|VOICE_STATE_UPDATES|GUILD_MEMBERS?_.*|USER_ACTIVITY_STATISTICS.*|EMBEDDED_ACTIVITY.*|THREAD_MEMBER_LIST_UPDATE|CHANNEL_RTC_.*|SPEAKING|WINDOW_.*|LOAD_MESSAGES_SUCCESS_CACHED|IMAGE_.*|MEDIA_.*|TRACK|ANALYTICS_.*|EXPERIMENT_TRIGGER|POGGERMODE_.*|DCF_.*|LOGIN_SUCCESSFUL_ACTIVITY_.*)$/;

export const sendTraceState = { status: "まだ", sends: 0, errors: 0 };

function time(at: number) {
    const d = new Date(at);
    const pad = (n: number, w = 2) => String(n).padStart(w, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** 記録を足す。直前と同じ文なら数だけ増やす */
export function traceSend(text: string, at = Date.now()) {
    const last = entries[entries.length - 1];
    if (last && last.text === text) {
        last.count++;
        last.at = at;
        return;
    }
    entries.push({ at, text: text.replace(/\s+/g, " ").slice(0, 220), count: 1 });
    if (entries.length > MAX_ENTRIES) entries.shift();
}

/** 診断に出す行（古い順） */
export function sendTraceLines(): string[] {
    return entries.map(e => `  ${time(e.at)} ${e.text}${e.count > 1 ? ` ×${e.count}` : ""}`);
}

export function resetSendTraceForTesting() {
    entries.length = 0;
    sendTraceState.sends = 0;
    sendTraceState.errors = 0;
}

function errorText(err: unknown) {
    if (err instanceof Error) return `${err.name}: ${err.message}`;
    if (err && typeof err === "object") return describeDeep(err, 1).slice(0, 160);
    return String(err);
}

function shortId(value: unknown) {
    return typeof value === "string" ? "…" + value.slice(-4) : typeof value;
}

/** sendMessage を包んで、呼ばれた・終わった・失敗したを残す（中身の文は残さない。長さだけ） */
export function traceSendMessage(args: any[], original: (...a: any[]) => any) {
    const t0 = Date.now();
    sendTraceState.sends++;
    const [channelId, message, , options] = args;
    const length = typeof message?.content === "string" ? message.content.length : -1;
    const optionKeys = options && typeof options === "object" ? Object.keys(options).slice(0, 8).join(",") : typeof options;
    traceSend(`送信：sendMessage が呼ばれた（チャンネル ${shortId(channelId)}・文字数 ${length}・引数 ${args.length}・オプション ${optionKeys}）`, t0);
    let out: any;
    try {
        out = original(...args);
    } catch (err) {
        sendTraceState.errors++;
        traceSend(`送信：sendMessage がすぐにエラー ${errorText(err)}`);
        throw err;
    }
    if (out && typeof out.then === "function") {
        out.then(
            (value: unknown) => traceSend(`送信：sendMessage が終わった（${Date.now() - t0}ms）${value === undefined ? "" : " " + describeDeep(value, 1).slice(0, 100)}`),
            (err: unknown) => {
                sendTraceState.errors++;
                traceSend(`送信：sendMessage が失敗（${Date.now() - t0}ms）${errorText(err)}`);
            }
        );
    } else {
        traceSend(`送信：sendMessage が返した ${typeof out}`);
    }
    return out;
}

/** Flux の操作の記録（種類と、わかる範囲の短い補足） */
export function traceDispatch(action: unknown) {
    const type = (action as { type?: unknown; } | null)?.type;
    if (typeof type !== "string" || NOISY.test(type)) return;
    let extra = "";
    const a = action as Record<string, any>;
    if (/MESSAGE|SEND|UPLOAD|SLOWMODE|DRAFT|CHAT_INPUT|AUTOMOD/.test(type)) {
        const parts: string[] = [];
        if (a.channelId) parts.push(`ch ${shortId(a.channelId)}`);
        if (a.message?.state) parts.push(`状態 ${a.message.state}`);
        if (a.reason !== undefined) parts.push(`理由 ${String(a.reason).slice(0, 40)}`);
        if (a.code !== undefined) parts.push(`コード ${a.code}`);
        if (parts.length) extra = `（${parts.join("・")}）`;
    }
    traceSend(`操作 ${type}${extra}`);
}

function hookConsole(level: "error" | "warn") {
    const c = (globalThis as { console?: Record<string, any>; }).console;
    if (!c || typeof c[level] !== "function" || c[level].__nexcordTrace) return;
    const original = c[level];
    const wrapped = function (this: unknown, ...parts: unknown[]) {
        try {
            const first = typeof parts[0] === "string" ? parts[0] : "";
            if (!first.startsWith("[Nexcord]")) {
                const text = parts.map(p => p instanceof Error ? errorText(p) : typeof p === "string" ? p : describeDeep(p, 1)).join(" ");
                traceSend(`${level === "error" ? "エラー表示" : "注意表示"} ${text}`);
            }
        } catch { }
        return original.apply(this, parts);
    };
    (wrapped as { __nexcordTrace?: boolean; }).__nexcordTrace = true;
    c[level] = wrapped;
}

function hookGlobalErrors() {
    const utils = (globalThis as { ErrorUtils?: { getGlobalHandler?: () => any; setGlobalHandler?: (fn: any) => void; }; }).ErrorUtils;
    if (!utils?.getGlobalHandler || !utils.setGlobalHandler) return false;
    const wrap = (handler: any) => {
        if (typeof handler !== "function" || handler.__nexcordTrace) return handler;
        const wrapped = function (this: unknown, err: unknown, isFatal?: boolean) {
            try {
                sendTraceState.errors++;
                traceSend(`JS のエラー${isFatal ? "（致命的）" : ""} ${errorText(err)}`);
            } catch { }
            return handler.call(this, err, isFatal);
        };
        wrapped.__nexcordTrace = true;
        return wrapped;
    };
    try {
        utils.setGlobalHandler(wrap(utils.getGlobalHandler()));
        before(utils, "setGlobalHandler", args => [wrap(args[0]), ...args.slice(1)]);
    } catch {
        return false;
    }
    return true;
}

/** 起動時に一度呼ぶ。Discord の部品が見つかったところから記録を始める */
export function installSendTrace() {
    waitFor(byProps("sendMessage", "editMessage"), actions => {
        try {
            instead(actions, "sendMessage", (args, original) => traceSendMessage(args, original));
            sendTraceState.status = "記録している";
            // ここまで来れば React Native の console と ErrorUtils はできている
            try { hookConsole("error"); hookConsole("warn"); } catch { }
            if (!hookGlobalErrors()) traceSend("（JS のエラーの受け口が見つからない）");
        } catch (err) {
            sendTraceState.status = `組み込めず（${errorText(err)}）`;
        }
    });
    waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), dispatcher => {
        try {
            before(dispatcher, "dispatch", args => {
                try { traceDispatch(args[0]); } catch { }
            });
        } catch { }
    });
}

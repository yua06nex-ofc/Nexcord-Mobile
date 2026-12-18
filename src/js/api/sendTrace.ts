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
// Nexcord 自身のログ（[Nexcord] で始まる）は、エラーのときだけ 1 行にして入れる。
//
// v0.0.38 の実機では、送信を押すと sendMessage が呼ばれる前に
// 「RangeError: Maximum call stack size exceeded (native stack depth)」が出ていた。
// どこで深くなったかを知るため、エラーの呼び出し順（スタック）を縮めて残す（最初の 3 つ）。

import { describeDeep } from "../lib/describe";
import { byProps, tracked, waitFor } from "../metro";
import { before, instead, patchCount } from "./patcher";

const MAX_ENTRIES = 60;
const entries: { at: number; text: string; count: number; }[] = [];

/** よく流れて、送信とは関係のない操作（記録すると大事なものが押し出される） */
const NOISY = /^(PRESENCE_UPDATES|PRESENCES_REPLACE|TYPING_START|TYPING_STOP|VOICE_STATE_UPDATES|GUILD_MEMBERS?_.*|USER_ACTIVITY_STATISTICS.*|EMBEDDED_ACTIVITY.*|THREAD_MEMBER_LIST_UPDATE|CHANNEL_RTC_.*|SPEAKING|WINDOW_.*|LOAD_MESSAGES_SUCCESS_CACHED|IMAGE_.*|MEDIA_.*|TRACK|ANALYTICS_.*|EXPERIMENT_TRIGGER|POGGERMODE_.*|DCF_.*|LOGIN_SUCCESSFUL_ACTIVITY_.*)$/;

export const sendTraceState = { status: "まだ", sends: 0, errors: 0 };

/** エラーの呼び出し順（縮めたもの）。最初の 3 つだけ */
const MAX_STACKS = 3;
const stacks: { title: string; frames: string[]; }[] = [];

/** スタックの 1 行を「関数名 @ファイル:列」に縮める */
function shortFrame(line: string): string | undefined {
    const text = line.trim();
    if (!text.startsWith("at ")) return undefined;
    const body = text.slice(3).replace(/address at /g, "");
    const m = /^(.*?)\s*\((.*)\)$/.exec(body);
    const name = (m ? m[1] : "").trim() || "無名";
    const where = (m ? m[2] : body).trim();
    const file = where.replace(/^.*[\\/]/, "");
    const loc = /^(.*?):(\d+):(\d+)$/.exec(file);
    const place = loc ? `${loc[1]}:${loc[2] === "1" ? "" : loc[2] + ":"}${loc[3]}` : file;
    return place && place !== name ? `${name} @${place}` : name;
}

/** 続いた同じ並び（1〜8 個の繰り返し）をまとめる */
export function condenseFrames(frames: string[], limit = 14): string[] {
    const out: string[] = [];
    let i = 0;
    while (i < frames.length && out.length < limit) {
        let done = false;
        for (let p = 1; p <= 8 && i + 2 * p <= frames.length; p++) {
            let same = true;
            for (let k = 0; k < p; k++) {
                if (frames[i + k] !== frames[i + p + k]) { same = false; break; }
            }
            if (!same) continue;
            let times = 2;
            while (i + (times + 1) * p <= frames.length) {
                let again = true;
                for (let k = 0; k < p; k++) {
                    if (frames[i + k] !== frames[i + times * p + k]) { again = false; break; }
                }
                if (!again) break;
                times++;
            }
            const seq = frames.slice(i, i + p);
            out.push(`${p === 1 ? seq[0] : `[${seq.join(" › ")}]`} ×${times}`);
            i += p * times;
            done = true;
            break;
        }
        if (!done) {
            out.push(frames[i]);
            i++;
        }
    }
    if (i < frames.length) out.push(`…ほか ${frames.length - i} 段`);
    return out;
}

/** スタックの文字列を縮める。上（深いほう）を詳しく、いちばん下（呼び出しのはじまり）も少し残す */
export function condenseStack(stack: unknown): string[] {
    if (typeof stack !== "string" || !stack) return [];
    const all = stack.split("\n");
    const frames: string[] = [];
    for (const line of all.slice(0, 400)) {
        const f = shortFrame(line);
        if (f) frames.push(f);
    }
    const top = condenseFrames(frames, 12);
    const bottomFrames: string[] = [];
    if (all.length > 400) {
        for (const line of all.slice(-8)) {
            const f = shortFrame(line);
            if (f) bottomFrames.push(f);
        }
    }
    return bottomFrames.length ? [...top, `…（全 ${all.length} 行）… ${bottomFrames.join(" ‹ ")}`] : top;
}

function keepStack(title: string, stack: unknown) {
    if (stacks.length >= MAX_STACKS) return;
    const frames = condenseStack(stack);
    if (frames.length) stacks.push({ title, frames });
}

/** 診断に出す、エラーの呼び出し順 */
export function sendStackLines(): string[] {
    const lines: string[] = [];
    for (const s of stacks) {
        lines.push(`  ${s.title}`);
        for (const f of s.frames) lines.push(`    ${f.slice(0, 200)}`);
    }
    return lines;
}

/** 診断用：sendMessage と editMessage を持つ部品の数と場所（包んだ数） */
export function sendTargetsReport(): string {
    const found: string[] = [];
    for (const mod of tracked.values()) {
        if (!mod.isInitialized) continue;
        const exports: any = mod.publicModule?.exports;
        if (!exports || typeof exports !== "object") continue;
        for (const [label, obj] of [["", exports], [".default", exports.default]] as const) {
            try {
                if (!obj || typeof obj.sendMessage !== "function" || typeof obj.editMessage !== "function") continue;
                const path = mod.filePath ?? `モジュール ${String(mod.id)}`;
                const count = patchCount(obj, "sendMessage");
                found.push(`${path.slice(path.lastIndexOf("/") + 1)}${label}${count ? `（instead ${count.instead}・before ${count.before}・after ${count.after}）` : "（包んでいない）"}`);
            } catch { }
        }
        if (found.length >= 6) break;
    }
    return found.length ? `${found.length} 個: ${found.join(", ")}` : "見つからない";
}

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
    stacks.length = 0;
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
        keepStack(`送信のエラー ${errorText(err)}`, (err as { stack?: unknown; } | null)?.stack);
        throw err;
    }
    if (out && typeof out.then === "function") {
        out.then(
            (value: unknown) => traceSend(`送信：sendMessage が終わった（${Date.now() - t0}ms）${value === undefined ? "" : " " + describeDeep(value, 1).slice(0, 100)}`),
            (err: unknown) => {
                sendTraceState.errors++;
                traceSend(`送信：sendMessage が失敗（${Date.now() - t0}ms）${errorText(err)}`);
                keepStack(`送信の失敗 ${errorText(err)}`, (err as { stack?: unknown; } | null)?.stack);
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
                if (level === "error") {
                    const err = parts.find(p => p instanceof Error) as Error | undefined;
                    if (err) keepStack(`エラー表示 ${errorText(err)}`, err.stack);
                }
            } else if (level === "error") {
                // Nexcord 自身のエラー：1 行目だけ。スタック（2 行目から）があれば縮めて残す
                const [head, ...rest] = first.split("\n");
                traceSend(`Nexcord のエラー ${head.replace(/^\[Nexcord\]\s*/, "")}`);
                if (rest.length) keepStack(`Nexcord のエラー ${head.replace(/^\[Nexcord\]\s*/, "").slice(0, 120)}`, rest.join("\n"));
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
                keepStack(`JS のエラー${isFatal ? "（致命的）" : ""} ${errorText(err)}`, (err as { stack?: unknown; } | null)?.stack);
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

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordProfiles/native.ts（同期サーバーとのやりとり）と、
 * store.ts の syncError の移植。
 * Windows 版はパソコン側（Node）の fetch で送るが、iOS 版は React Native の fetch で送る。
 * 送り先は利用者が設定した自分のサーバー（WebDAV など）だけで、ほかのサーバーには送らない。
 * 送るのは暗号化したあとの文字だけ（暗号化は crypto.ts で、この iPhone の中で行う）。
 * 確かめること（https だけ・URL にユーザー名を入れない・# を付けない・大きさ・時間切れ）は Windows 版と同じ。
 * React Native の fetch はリダイレクトを止められないので、redirect: "error" は頼みとして渡すだけになる。
 */

import { toBase64, utf8Encode } from "../../lib/encoding";
import { hostOf } from "../../lib/url";

export const MAX_BYTES = 20 * 1024 * 1024;
export const TIMEOUT_MS = 30_000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type SyncResult =
    | { success: true; status: number; body: string; }
    | { success: false; status: number; error: string; };

/** 同期先のアドレスを確かめる。使えなければ null（Windows 版の checkUrl と同じ決まり） */
export function checkUrl(value: unknown): string | null {
    if (typeof value !== "string" || value.length > 1024) return null;
    const url = value.trim();
    const match = /^(https?):\/\/([^/?#\s]+)[^#\s]*$/i.exec(url);
    if (!match) return null;
    // URL の中のユーザー名・パスワードは使わない（設定の欄で入れる）
    if (match[2].includes("@")) return null;
    const host = hostOf(url);
    if (!host) return null;
    const scheme = match[1].toLowerCase();
    const local = scheme === "http" && LOCAL_HOSTS.has(host);
    if (scheme !== "https" && !local) return null;
    return url;
}

/** 認証のヘッダー。ユーザー名があれば Basic、なければパスワードを Bearer として送る。使えない値なら null */
export function authHeader(user: unknown, password: unknown): string | null {
    if (typeof user !== "string" || typeof password !== "string" || user.length > 256 || password.length > 1024) return null;
    if (/[\r\n]/.test(user + password)) return null;
    if (user) return `Basic ${toBase64(utf8Encode(`${user}:${password}`))}`;
    return password ? `Bearer ${password}` : "";
}

/** うまくいかなかったときの文（Windows 版の sync.error.* と同じ） */
export function syncErrorText(status: number, error: string) {
    if (status === 401 || status === 403) return "サーバーのユーザー名かパスワードが違います。";
    if (status === 404) return "サーバーに同期ファイルがまだありません。先に別の端末からアップロードしてください。";
    if (status > 0) return `サーバーがエラーを返しました（${status}）。`;
    if (error === "bad_url") return "同期先のアドレスが正しくありません。https:// から始まるアドレスを設定してください。";
    if (error === "timeout") return "サーバーから応答がありませんでした。";
    if (error === "too_large") return "同期ファイルが大きすぎます。";
    return "サーバーに接続できませんでした。";
}

type Fetch = (url: string, init: Record<string, unknown>) => Promise<{ ok: boolean; status: number; text(): Promise<string>; }>;

async function send(url: string, auth: string, method: "GET" | "PUT", body: string | undefined, fetcher: Fetch): Promise<SyncResult> {
    const controller = typeof AbortController === "function" ? new AbortController() : undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"timeout">(resolve => {
        timer = setTimeout(() => {
            try { controller?.abort(); } catch { }
            resolve("timeout");
        }, TIMEOUT_MS);
    });
    try {
        const request = (async () => {
            const res = await fetcher(url, {
                method,
                redirect: "error",
                signal: controller?.signal,
                headers: {
                    "User-Agent": "Nexcord-Sync/1",
                    ...(auth && { Authorization: auth }),
                    ...(body !== undefined && { "Content-Type": "application/json" })
                },
                body
            });
            const text = method === "GET" && res.ok ? await res.text() : "";
            return { res, text };
        })();
        const result = await Promise.race([request, timeout]);
        if (result === "timeout") {
            request.catch(() => { });
            return { success: false, status: 0, error: "timeout" };
        }
        const { res, text } = result;
        if (!res.ok) return { success: false, status: res.status, error: "" };
        if (text.length > MAX_BYTES) return { success: false, status: 0, error: "too_large" };
        return { success: true, status: res.status, body: text };
    } catch (err) {
        const name = (err as Error)?.name;
        return { success: false, status: 0, error: name === "AbortError" || name === "TimeoutError" ? "timeout" : "network" };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

const defaultFetch: Fetch = (url, init) => fetch(url, init as never) as never;

/** 暗号化した文字をサーバーに置く（PUT） */
export async function upload(url: unknown, user: unknown, password: unknown, body: unknown, fetcher: Fetch = defaultFetch): Promise<SyncResult> {
    const target = checkUrl(url);
    const auth = authHeader(user, password);
    if (!target) return { success: false, status: 0, error: "bad_url" };
    if (auth === null) return { success: false, status: 0, error: "bad_auth" };
    if (typeof body !== "string" || body.length > MAX_BYTES) return { success: false, status: 0, error: "too_large" };
    return send(target, auth, "PUT", body, fetcher);
}

/** サーバーから暗号化した文字を取ってくる（GET） */
export async function download(url: unknown, user: unknown, password: unknown, fetcher: Fetch = defaultFetch): Promise<SyncResult> {
    const target = checkUrl(url);
    const auth = authHeader(user, password);
    if (!target) return { success: false, status: 0, error: "bad_url" };
    if (auth === null) return { success: false, status: 0, error: "bad_auth" };
    return send(target, auth, "GET", undefined, fetcher);
}

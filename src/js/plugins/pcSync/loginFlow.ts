/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Nexcord のログイン画面の、画面に頼らない部分（Discord の API の答えの読み方）。
 * Discord のログインは、POST /auth/login のあと、二段階認証があれば POST /auth/mfa/<方法> で続ける。
 * パスキー（webauthn）は、署名し直したアプリでは iOS が出してくれないので、ここでは扱わない。
 */

/** 二段階認証の方法（Discord の API の名前のまま） */
export type MfaMethod = "totp" | "backup" | "sms";

export const MFA_LABELS: Record<MfaMethod, string> = {
    totp: "認証アプリのコード",
    backup: "バックアップコード",
    sms: "SMS のコード"
};

export type LoginStep =
    | { kind: "token"; token: string; }
    | { kind: "mfa"; ticket: string; methods: MfaMethod[]; passkey: boolean; instanceId?: string; }
    | { kind: "captcha"; }
    | { kind: "error"; message: string; };

const TOKEN_SHAPE = /^[\w-]{10,}\.[\w-]{4,}\.[\w-]{10,}$/;

/** Discord の答え（本文）を読む。status は HTTP の番号（分からなければ 0） */
export function readLoginAnswer(body: unknown, status = 200): LoginStep {
    const b = body && typeof body === "object" ? body as Record<string, any> : {};
    if (Array.isArray(b.captcha_key) || typeof b.captcha_sitekey === "string") return { kind: "captcha" };
    if (typeof b.token === "string" && TOKEN_SHAPE.test(b.token)) return { kind: "token", token: b.token };
    if (b.mfa === true && typeof b.ticket === "string" && b.ticket) {
        const methods: MfaMethod[] = [];
        if (b.totp === true) methods.push("totp");
        if (b.backup === true || b.totp === true) methods.push("backup");
        if (b.sms === true) methods.push("sms");
        return { kind: "mfa", ticket: b.ticket, methods, passkey: !!b.webauthn, instanceId: typeof b.login_instance_id === "string" ? b.login_instance_id : undefined };
    }
    return { kind: "error", message: loginErrorMessage(b, status) };
}

/** よくある失敗を日本語にする */
export function loginErrorMessage(body: Record<string, any>, status: number): string {
    const code = Number(body.code);
    const fieldErrors = body.errors && typeof body.errors === "object" ? JSON.stringify(body.errors) : "";
    if (/INVALID_LOGIN|PASSWORD_DOES_NOT_MATCH|INVALID_PASSWORD/.test(fieldErrors) || code === 50035 && /login|password/.test(fieldErrors)) {
        return "メールアドレス（電話番号）かパスワードが違います";
    }
    if (code === 60008 || /INVALID_MFA_CODE|invalid two-factor/i.test(fieldErrors + String(body.message ?? ""))) return "コードが違います。新しいコードで、もう一度入れてください";
    if (code === 60006 || /ticket/i.test(String(body.message ?? ""))) return "時間がたちすぎました。最初からやり直してください";
    if (code === 70007 || /ACCOUNT_LOGIN_VERIFICATION_EMAIL/.test(fieldErrors)) return "新しい場所からのログインです。Discord から届いたメールで、ログインを許可してから、もう一度押してください";
    if (status === 429) return "試した回数が多すぎます。しばらく待ってから、もう一度押してください";
    if (status >= 500) return "Discord が混み合っているか、止まっています。しばらく待ってください";
    const message = typeof body.message === "string" ? body.message.slice(0, 80) : "";
    return `ログインできませんでした${status ? `（${status}）` : ""}${message ? ` ${message}` : ""}`;
}

/** 入れたコードを、送る形にそろえる（空白とハイフンを外す）。形が違えば "" */
export function normalizeMfaCode(method: MfaMethod, text: string): string {
    const code = text.replace(/[\s-]/g, "").toLowerCase();
    if (method === "backup") return /^[a-z0-9]{8}$/.test(code) ? code : "";
    return /^\d{6}$/.test(code) ? code : "";
}

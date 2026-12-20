/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Nexcord のログイン画面。メール（電話番号）とパスワードのあと、二段階認証の方法（認証アプリのコード・バックアップコード・SMS）を
 * はじめから並べて選べるようにする。パスキーは、署名し直したアプリでは iOS が出してくれないので、代わりに「PC でログイン」を案内する。
 * Discord の API は Discord の中の通信の部品で呼ぶ（Discord のアプリと同じ形で送るため）。
 * パスワード・コード・受け取ったログインは、この画面の中だけで使い、保存もログへの書き出しもしない。
 * Discord がロボットでないかの確かめ（captcha）を求めたときは、Discord のログイン画面か「PC でログイン」を案内する（代わりに解かない）。
 */

import { log } from "../../logger";
import { byProps, find, findByProps } from "../../metro";
import { COLORS, withAlpha } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { loginErrorMessage, type LoginStep, MFA_LABELS, type MfaMethod, normalizeMfaCode, readLoginAnswer } from "./loginFlow";

interface Http { post: (options: Record<string, unknown>) => Promise<any>; }

function http(): Http | undefined {
    try {
        const api = find(byProps("get", "post", "put", "patch", "del")) as Http | undefined;
        return typeof api?.post === "function" ? api : undefined;
    } catch {
        return undefined;
    }
}

/** Discord に送り、HTTP の番号と本文を返す（失敗の答え 4xx・5xx も本文を読む）。部品がなければ undefined */
async function post(url: string, body: Record<string, unknown>): Promise<{ status: number; body: unknown; } | undefined> {
    const api = http();
    if (!api) return undefined;
    try {
        const res = await api.post({ url, body, oldFormErrors: false });
        return { status: Number(res?.status) || 200, body: res?.body ?? res };
    } catch (err: any) {
        const status = Number(err?.status ?? err?.statusCode) || 0;
        if (!err?.body) log("warn", "Nexcord でログイン: 送れませんでした", status);
        return { status, body: err?.body };
    }
}

async function send(url: string, body: Record<string, unknown>): Promise<LoginStep> {
    const res = await post(url, body);
    if (!res) return { kind: "error", message: "Discord の通信の部品が見つかりません" };
    return readLoginAnswer(res.body, res.status);
}

function logIn(token: string) {
    const actions = findByProps("loginToken") ?? findByProps("login", "logout", "switchAccountToken");
    if (typeof actions?.loginToken === "function") return void actions.loginToken(token);
    if (typeof actions?.switchAccountToken === "function") return void actions.switchAccountToken(token);
    throw new Error("Discord のログインの部品が見つかりません");
}

const CAPTCHA_LINE = "Discord が「ロボットでないか」の確かめを求めました。いまは Discord のログイン画面か、下の「PC でログイン」を使ってください";

function Field(props: { label: string; value: string; onChange: (v: string) => void; secure?: boolean; kind?: string; placeholder?: string; editable: boolean; numeric?: boolean; onSubmit?: () => void; }) {
    const { View, Text, TextInput } = getReactNative();
    if (!TextInput) return null;
    return h(View, { style: { marginTop: 14 } },
        h(Text, { style: { color: COLORS.muted, fontSize: 13, fontWeight: "700", marginBottom: 6 } }, props.label),
        h(TextInput, {
            value: props.value,
            onChangeText: props.onChange,
            secureTextEntry: !!props.secure,
            textContentType: props.kind,
            autoComplete: props.kind === "password" ? "password" : props.kind === "oneTimeCode" ? "one-time-code" : "username",
            autoCapitalize: "none",
            autoCorrect: false,
            keyboardType: props.numeric ? "number-pad" : props.kind === "username" ? "email-address" : "default",
            placeholder: props.placeholder,
            placeholderTextColor: withAlpha(COLORS.muted, 0.7),
            editable: props.editable,
            returnKeyType: "go",
            onSubmitEditing: props.onSubmit,
            style: { color: COLORS.text, fontSize: 17, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: withAlpha(COLORS.text, 0.05), paddingHorizontal: 14, paddingVertical: 13 }
        }));
}

function Button(props: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean; }) {
    const { View, Text, Pressable } = getReactNative();
    return h(Pressable, { onPress: props.onPress, disabled: props.disabled, accessibilityRole: "button", style: ({ pressed }: { pressed: boolean; }) => ({ marginTop: 12, opacity: props.disabled ? 0.45 : pressed ? 0.8 : 1 }) },
        h(View, { style: { borderRadius: 14, paddingVertical: 14, alignItems: "center", backgroundColor: props.primary ? COLORS.accent : "transparent", borderWidth: props.primary ? 0 : 1, borderColor: COLORS.border } },
            h(Text, { style: { color: props.primary ? "#ffffff" : COLORS.text, fontSize: 16, fontWeight: "800" } }, props.label)));
}

function MethodChip(props: { label: string; selected: boolean; onPress: () => void; }) {
    const { View, Text, Pressable } = getReactNative();
    return h(Pressable, { onPress: props.onPress, accessibilityRole: "button", accessibilityState: { selected: props.selected }, style: { marginRight: 8, marginTop: 8 } },
        h(View, { style: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: props.selected ? withAlpha(COLORS.accent, 0.25) : withAlpha(COLORS.text, 0.05), borderWidth: 1, borderColor: props.selected ? COLORS.accent : COLORS.border } },
            h(Text, { style: { color: props.selected ? COLORS.text : COLORS.muted, fontSize: 14, fontWeight: "700" } }, props.label)));
}

type Mfa = Extract<LoginStep, { kind: "mfa"; }>;

/** ログイン画面（全画面）。onPcLogin は「PC でログイン」を開く */
export function NexcordLoginScreen(props: { onClose: () => void; onPcLogin: () => void; }) {
    const React = getReact();
    const { View, Text, Pressable, ScrollView, KeyboardAvoidingView } = getReactNative();
    const [login, setLogin] = React.useState("");
    const [password, setPassword] = React.useState("");
    const [code, setCode] = React.useState("");
    const [mfa, setMfa] = React.useState(null as Mfa | null);
    const [method, setMethod] = React.useState("totp" as MfaMethod);
    const [smsSent, setSmsSent] = React.useState(false);
    const [line, setLine] = React.useState("");
    const [busy, setBusy] = React.useState(false);

    const finish = (step: LoginStep) => {
        if (step.kind === "token") {
            setLine("ログインしています…");
            setPassword("");
            setCode("");
            try {
                logIn(step.token);
                props.onClose();
            } catch (err) {
                setLine(String((err as Error)?.message ?? err));
            }
            return;
        }
        if (step.kind === "mfa") {
            setMfa(step);
            setMethod(step.methods[0] ?? "totp");
            setLine(step.methods.length ? "" : "使える二段階認証の方法がありません（パスキーだけのときは「PC でログイン」を使ってください）");
            return;
        }
        setLine(step.kind === "captcha" ? CAPTCHA_LINE : step.message);
    };

    const run = (work: () => Promise<LoginStep>) => {
        if (busy) return;
        setBusy(true);
        setLine("");
        work().then(finish).catch(() => setLine("つながりませんでした。電波を確かめてください")).finally(() => setBusy(false));
    };

    const submitAccount = () => {
        if (!login.trim() || !password) return setLine("メールアドレス（電話番号）とパスワードを入れてください");
        run(() => send("/auth/login", { login: login.trim(), password, undelete: false, login_source: null, gift_code_sku_id: null }));
    };

    const submitCode = () => {
        if (!mfa) return;
        const value = normalizeMfaCode(method, code);
        if (!value) return setLine(method === "backup" ? "バックアップコードは 8 文字です" : "コードは 6 桁の数字です");
        run(() => send(`/auth/mfa/${method}`, { code: value, ticket: mfa.ticket, login_source: null, gift_code_sku_id: null, login_instance_id: mfa.instanceId }));
    };

    const sendSms = () => {
        if (!mfa || busy) return;
        setBusy(true);
        setLine("");
        post("/auth/mfa/sms/send", { ticket: mfa.ticket })
            .then(res => {
                if (res && res.status >= 200 && res.status < 300) {
                    setSmsSent(true);
                    const phone = (res.body as { phone?: unknown; } | undefined)?.phone;
                    setLine(`SMS を送りました${typeof phone === "string" ? `（${phone.slice(0, 20)}）` : ""}。届いたコードを入れてください`);
                } else {
                    setLine(res ? loginErrorMessage((res.body ?? {}) as Record<string, any>, res.status) : "Discord の通信の部品が見つかりません");
                }
            })
            .catch(() => setLine("つながりませんでした。電波を確かめてください"))
            .finally(() => setBusy(false));
    };

    const Avoid = KeyboardAvoidingView ?? View;
    return h(View, { style: { flex: 1, backgroundColor: COLORS.base } },
        h(Avoid, { behavior: "padding", style: { flex: 1 } },
            h(ScrollView, { keyboardShouldPersistTaps: "handled", contentContainerStyle: { paddingHorizontal: 24, paddingTop: 70, paddingBottom: 40 } },
                h(View, { style: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" } },
                    h(Text, { style: { color: COLORS.accent, fontSize: 14, fontWeight: "900", letterSpacing: 2 } }, "NEXCORD"),
                    h(Pressable, { onPress: props.onClose, hitSlop: 12, accessibilityRole: "button" }, h(Text, { style: { color: COLORS.muted, fontSize: 15, fontWeight: "700" } }, "閉じる"))),
                h(Text, { style: { color: COLORS.text, fontSize: 30, fontWeight: "900", marginTop: 18 } }, mfa ? "本人の確かめ" : "おかえりなさい"),
                h(Text, { style: { color: COLORS.muted, fontSize: 15, lineHeight: 22, marginTop: 8 } },
                    mfa ? "二段階認証の方法を選んで、コードを入れてください。" : "Discord のアカウントでログインします。"),
                mfa
                    ? h(View, null,
                        h(View, { style: { flexDirection: "row", flexWrap: "wrap", marginTop: 14 } },
                            ...mfa.methods.map(m => h(MethodChip, { key: m, label: MFA_LABELS[m], selected: m === method, onPress: () => { setMethod(m); setCode(""); setLine(""); } }))),
                        method === "sms" && !smsSent ? h(Button, { label: "SMS でコードを送る", onPress: sendSms, disabled: busy }) : null,
                        h(Field, { label: MFA_LABELS[method], value: code, onChange: setCode, kind: "oneTimeCode", numeric: method !== "backup", placeholder: method === "backup" ? "8 文字のバックアップコード" : "6 桁のコード", editable: !busy, onSubmit: submitCode }),
                        h(Button, { label: busy ? "確かめています…" : "ログイン", onPress: submitCode, primary: true, disabled: busy }),
                        mfa.passkey ? h(Text, { style: { color: COLORS.muted, fontSize: 13, lineHeight: 19, marginTop: 12 } }, "パスキーは、この iPhone の Nexcord では iOS が出してくれません。パスキーしかないときは「PC でログイン」を使ってください。") : null,
                        h(Button, { label: "最初からやり直す", onPress: () => { setMfa(null); setCode(""); setSmsSent(false); setLine(""); }, disabled: busy }))
                    : h(View, null,
                        h(Field, { label: "メールアドレスまたは電話番号", value: login, onChange: setLogin, kind: "username", editable: !busy, onSubmit: submitAccount }),
                        h(Field, { label: "パスワード", value: password, onChange: setPassword, kind: "password", secure: true, editable: !busy, onSubmit: submitAccount }),
                        h(Button, { label: busy ? "ログインしています…" : "ログイン", onPress: submitAccount, primary: true, disabled: busy })),
                line ? h(View, { style: { marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: withAlpha(COLORS.text, 0.06) } },
                    h(Text, { style: { color: COLORS.text, fontSize: 14, lineHeight: 20 } }, line)) : null,
                h(View, { style: { flexDirection: "row", alignItems: "center", marginTop: 26 } },
                    h(View, { style: { flex: 1, height: 1, backgroundColor: COLORS.border } }),
                    h(Text, { style: { color: COLORS.muted, fontSize: 12, marginHorizontal: 10 } }, "ほかの方法"),
                    h(View, { style: { flex: 1, height: 1, backgroundColor: COLORS.border } })),
                h(Button, { label: "PC でログイン（パスキーのとき）", onPress: props.onPcLogin, disabled: busy }),
                h(Text, { style: { color: COLORS.muted, fontSize: 12, lineHeight: 18, marginTop: 18 } },
                    "パスワードとコードは Discord に送るだけで、Nexcord は保存も記録もしません。Discord の元のログイン画面は、この画面を閉じると使えます。"))));
}

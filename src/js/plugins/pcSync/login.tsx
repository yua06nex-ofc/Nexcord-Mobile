/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * PC でログイン：パスキーや二段階認証が iPhone の Discord で通らないときのための入口。
 * Windows 版 Nexcord の「iPhone にログインを送る」を押すと、PC が Discord 公式の「QR コードでログイン」と同じしくみで
 * iPhone 用の新しいログインを作り、合言葉で暗号化して同じ Wi-Fi に 3 分間だけ置く。
 * ここでは、ログインしていないときだけ画面の上に「PC でログイン」を出し、それを受け取って復号し、Discord にログインする。
 * 受け取ったものはこの関数の中だけで使い、保存もログへの書き出しもしない。
 */

import { getStore } from "../../api/messageRows";
import { log } from "../../logger";
import { findByProps } from "../../metro";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { decrypt } from "../nexcordProfiles/crypto";
import { formatCode, keyIdFor, normalizeCode, parseLoginPayload } from "./keys";
import { NexcordLoginScreen } from "./nexcordLogin";
import { candidates, findPc, getText, loginUrl, ownAddress } from "./net";

export interface LoginStore {
    code: string;
    host: string;
}

let store: LoginStore | null = null;

function authStore() {
    return getStore("AuthenticationStore");
}

/** ログインしているか。分からないときは true（ボタンを出さない） */
function isLoggedIn() {
    const auth = authStore();
    if (!auth) return true;
    try {
        return !!(auth.getId?.() || auth.getToken?.());
    } catch {
        return true;
    }
}

function logIn(token: string) {
    const actions = findByProps("login", "logout", "switchAccountToken") ?? findByProps("switchAccountToken");
    if (typeof actions?.switchAccountToken !== "function") throw new Error("Discord のログインの部品が見つかりません");
    actions.switchAccountToken(token);
}

async function receive(codeText: string, setLine: (line: string) => void): Promise<boolean> {
    const code = normalizeCode(codeText);
    if (!code || !store) {
        setLine("合言葉は 16 文字です。Windows 版の「iPhone と同期」に出ているとおりに入れてください");
        return false;
    }
    if (store.code !== code) {
        store.code = code;
        store.host = "";
    }
    const keyId = keyIdFor(code);
    setLine("同じ Wi-Fi の中で PC を探しています…");
    let found = store.host ? await findPc(keyId, [store.host]) : null;
    if (!found) {
        const own = await ownAddress();
        if (!own) {
            setLine("Wi-Fi のアドレスが分かりません。Wi-Fi につないで、「ローカルネットワーク」の許可を確かめてください");
            return false;
        }
        found = await findPc(keyId, candidates(own, store.host || null));
        if (!found) {
            setLine("PC が見つかりません。PC の Discord を開いて、同じ Wi-Fi につないでください（合言葉が違う場合も見つかりません）");
            return false;
        }
        store.host = found.host;
    }
    setLine("受け取っています…");
    const res = await getText(loginUrl(found.host, keyId));
    if (!res || res.status === 404) {
        setLine("PC でまだ送られていません。Windows 版の「iPhone と同期」で「iPhone にログインを送る」を押してから、もう一度押してください");
        return false;
    }
    if (res.status !== 200) {
        setLine(`受け取れませんでした（${res.status}）`);
        return false;
    }
    const plain = await decrypt(res.body, code);
    if (!plain.ok) {
        setLine("復号できませんでした（合言葉が違います）");
        return false;
    }
    const token = parseLoginPayload(plain.plain, Date.now());
    if (!token) {
        setLine("受け取ったログインが古いか、形が違います。PC でもう一度送ってください");
        return false;
    }
    setLine("ログインしています…");
    logIn(token);
    return true;
}

function LoginSheet(props: { onClose: () => void; }) {
    const React = getReact();
    const { View, Text, Pressable, TextInput } = getReactNative();
    const [code, setCode] = React.useState(() => (store?.code ? formatCode(store.code) : ""));
    const [line, setLine] = React.useState("");
    const [busy, setBusy] = React.useState(false);

    const go = () => {
        if (busy) return;
        setBusy(true);
        receive(code, setLine)
            .then(done => { if (done) props.onClose(); })
            .catch(err => {
                log("warn", "PC でログイン: うまくいきませんでした", String((err as Error)?.message ?? err));
                setLine(`うまくいきませんでした（${String((err as Error)?.message ?? err).slice(0, 60)}）`);
            })
            .finally(() => setBusy(false));
    };

    const button = (label: string, onPress: () => void, primary: boolean, disabled = false) =>
        h(Pressable, { onPress, disabled, accessibilityRole: "button", style: { flex: 1, opacity: disabled ? 0.45 : 1 } },
            h(View, { style: { borderRadius: 12, paddingVertical: 12, alignItems: "center", backgroundColor: primary ? COLORS.accent : COLORS.tile, borderWidth: primary ? 0 : 1, borderColor: COLORS.border } },
                h(Text, { style: { color: primary ? "#ffffff" : COLORS.text, fontSize: 15, fontWeight: "700" } }, label)));

    return h(View, { style: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", paddingHorizontal: 20 } },
        h(View, { style: { backgroundColor: COLORS.base, borderRadius: 18, padding: 20, borderWidth: 1, borderColor: COLORS.border } },
            h(Text, { style: { color: COLORS.text, fontSize: 20, fontWeight: "800" } }, "PC でログイン"),
            h(Text, { style: { color: COLORS.muted, fontSize: 14, lineHeight: 20, marginTop: 8 } },
                "パスキーや二段階認証が通らないときに使います。先に Windows 版 Nexcord の 設定 →「iPhone と同期」で「iPhone にログインを送る」を押してから、ここで受け取ってください。同じ Wi-Fi が必要です。"),
            TextInput ? h(TextInput, {
                value: code,
                onChangeText: setCode,
                placeholder: "合言葉（ABCD-EFGH-JKMN-PQRS）",
                placeholderTextColor: COLORS.muted,
                autoCapitalize: "characters",
                autoCorrect: false,
                editable: !busy,
                style: { marginTop: 14, color: COLORS.text, fontSize: 17, letterSpacing: 1, borderRadius: 11, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.tile, paddingHorizontal: 12, paddingVertical: 10 }
            }) : null,
            line ? h(Text, { style: { color: COLORS.text, fontSize: 14, lineHeight: 20, marginTop: 12 } }, line) : null,
            h(View, { style: { flexDirection: "row", gap: 10, marginTop: 16 } },
                button("閉じる", props.onClose, false, busy),
                button(busy ? "受け取っています…" : "受け取ってログイン", go, true, busy))));
}

/** ログインしていないときだけ、画面の上に「Nexcord でログイン」を出す（押すと Nexcord のログイン画面。そこから「PC でログイン」も開ける） */
export function PcLoginLayer() {
    const React = getReact();
    const { View, Text, Pressable, Modal } = getReactNative();
    const [loggedIn, setLoggedIn] = React.useState(isLoggedIn);
    const [open, setOpen] = React.useState(false);
    const [screen, setScreen] = React.useState(false);

    React.useEffect(() => {
        const update = () => setLoggedIn(isLoggedIn());
        const auth = authStore();
        // 電池のため、見張るのはストアの変化だけ（時間ごとに確かめない）
        auth?.addChangeListener?.(update);
        update();
        return () => { auth?.removeChangeListener?.(update); };
    }, []);

    if (loggedIn) return null;
    return h(View, { pointerEvents: "box-none", style: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } },
        h(Pressable, {
            onPress: () => setScreen(true),
            accessibilityRole: "button",
            accessibilityLabel: "Nexcord でログイン",
            style: { position: "absolute", top: 58, alignSelf: "center" }
        }, h(View, { style: { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: COLORS.accent } },
            h(Text, { style: { color: "#ffffff", fontSize: 14, fontWeight: "800" } }, "Nexcord でログイン"))),
        h(Modal, { visible: screen, animationType: "slide", presentationStyle: "fullScreen", onRequestClose: () => setScreen(false) },
            screen ? h(NexcordLoginScreen, { onClose: () => setScreen(false), onPcLogin: () => { setScreen(false); setTimeout(() => setOpen(true), 450); } }) : null),
        h(Modal, { visible: open, transparent: true, animationType: "fade", onRequestClose: () => setOpen(false) },
            open ? h(LoginSheet, { onClose: () => setOpen(false) }) : null));
}

export function setLoginStore(next: LoginStore | null) {
    store = next;
}

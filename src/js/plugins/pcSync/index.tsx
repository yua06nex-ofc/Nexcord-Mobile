/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * PC と同期：Windows 版の Nexcord（iPhone と同期のプラグイン）から、Mirei AI の設定（API キーなど）を自動で受け取る。
 * 最初の 1 回だけ、Windows 版に出る合言葉を入れる。あとは、起動したときと、アプリに戻ってきたとき（10 分に 1 回まで）に、
 * 同じ Wi-Fi の PC へ「変わったか」だけを聞き、変わっていたら暗号化した設定を受け取って、この iPhone の中で復号する。
 * 外のサーバーは使わない。合言葉と API キーは、Wi-Fi の上にも流れない（流れるのは暗号化したものだけ）。
 * 暗号化の形は、プロファイルの同期と同じ nexcord-sync v1（PBKDF2-SHA256 と AES-256-GCM）。
 */

import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { log } from "../../logger";
import { byProps, waitFor } from "../../metro";
import { addOverlayLayer } from "../../ui/overlay";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { settings as mireiSettings } from "../mireiAI/settings";
import { decrypt } from "../nexcordProfiles/crypto";
import { type ApplyTarget, applyReceived, formatCode, keyIdFor, type MireiKey, normalizeCode, parsePayload, revFor } from "./keys";
import { type LoginStore, PcLoginLayer, setLoginStore } from "./login";
import { candidates, findPc, getText, ownAddress, syncUrl } from "./net";

const NAME = "NexcordPcSync";
/** アプリに戻ってきたときに聞く間隔 */
const RECHECK_MS = 10 * 60_000;
/** 前の PC が見つからないとき、Wi-Fi の中を探し直す間隔（自動のとき） */
const RESCAN_MS = 60 * 60_000;

export const pcSyncState = {
    status: "止まっている",
    last: "",
    checks: 0,
    received: 0,
    scans: 0,
    running: false
};
const listeners = new Set<() => void>();
function changed() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}
function setStatus(status: string) {
    pcSyncState.status = status;
    changed();
}

const settings = definePluginSettings({
    panel: {
        type: "component",
        label: "PC と同期",
        component: () => h(SyncPanel, null)
    },
    code: {
        type: "string",
        secret: true,
        label: "合言葉",
        description: "Windows 版 Nexcord の設定 →「iPhone と同期」に出る 16 文字（ハイフンはあってもなくても大丈夫です）",
        placeholder: "ABCD-EFGH-JKMN-PQRS",
        default: "",
        isValid: value => !value.trim() || normalizeCode(value) ? true : "合言葉は 16 文字です。Windows 版に出ているとおりに入れてください（0・O・1・I・L・U は使いません）",
        onChange: () => {
            settings.store.host = "";
            settings.store.rev = "";
            void syncNow("manual");
        }
    },
    host: { type: "string", label: "見つけた PC のアドレス", default: "", hidden: true },
    rev: { type: "string", label: "最後に受け取った印", default: "", hidden: true },
    lastSync: { type: "number", label: "最後に受け取ったとき", default: 0, hidden: true },
    lastScan: { type: "number", label: "最後に探したとき", default: 0, hidden: true }
});

const mireiTarget: ApplyTarget = {
    get: key => (mireiSettings.store as Record<string, unknown>)[key],
    set: (key, value) => { (mireiSettings.store as Record<string, unknown>)[key] = value; },
    choices: key => {
        const def = (mireiSettings.defs as Record<string, any>)[key];
        return def?.type === "select" ? def.options.map((o: { value: string; }) => o.value) : null;
    },
    range: key => {
        const def = (mireiSettings.defs as Record<string, any>)[key];
        return def?.type === "number" ? { min: def.min, max: def.max } : null;
    }
};

const LABELS: Partial<Record<MireiKey, string>> = {
    nvidiaKey: "NVIDIA のキー",
    geminiKey: "Gemini のキー",
    groqKey: "Groq のキー",
    openrouterKey: "OpenRouter のキー"
};

function describeChanges(keys: MireiKey[]) {
    const named = keys.map(key => LABELS[key]).filter(Boolean);
    const others = keys.length - named.length;
    return [...named, others ? `ほか ${others} 項目` : ""].filter(Boolean).join("・");
}

/**
 * 同期する。manual は設定の画面から（見つからなければすぐ Wi-Fi の中を探す）、auto は起動や戻ってきたとき
 */
export async function syncNow(mode: "manual" | "auto"): Promise<void> {
    const code = normalizeCode(settings.store.code);
    if (!code) return setStatus("合言葉が入っていない");
    if (pcSyncState.running) return;
    pcSyncState.running = true;
    pcSyncState.checks++;
    try {
        const keyId = keyIdFor(code);
        const saved = settings.store.host || null;
        let found = saved ? await findPc(keyId, [saved]) : null;
        if (!found) {
            const now = Date.now();
            if (mode === "auto" && saved && now - settings.store.lastScan < RESCAN_MS) {
                return setStatus("PC が見つからない（PC の Discord が閉じているか、別の Wi-Fi）");
            }
            setStatus("同じ Wi-Fi の中で PC を探しています…");
            settings.store.lastScan = now;
            pcSyncState.scans++;
            const own = await ownAddress();
            if (!own) return setStatus("Wi-Fi のアドレスが分からない（Wi-Fi につながっていない・ローカルネットワークの許可がない）");
            found = await findPc(keyId, candidates(own, saved));
            if (!found) {
                if (mode === "manual") showToast({ title: "PC が見つかりません", body: "PC の Discord を開いて、同じ Wi-Fi につないでください。初めてのときは、iPhone の「ローカルネットワーク」の許可も必要です" });
                return setStatus("PC が見つからない（PC の Discord が閉じているか、別の Wi-Fi・合言葉が違う）");
            }
            settings.store.host = found.host;
        }
        if (found.rev === settings.store.rev) {
            pcSyncState.last = `変わっていない（${found.host}）`;
            return setStatus("最新");
        }
        setStatus("受け取っています…");
        const res = await getText(syncUrl(found.host, keyId));
        if (!res || res.status !== 200) return setStatus(`受け取れなかった（${res?.status ?? "届かない"}）`);
        setStatus("復号しています…");
        const plain = await decrypt(res.body, code);
        if (!plain.ok) return setStatus(plain.reason === "passphrase" ? "復号できない（合言葉が違う）" : "受け取った形が違う");
        // PC が返した印と中身が合っているか（途中で差し替えられていないか）
        if (revFor(code, plain.plain) !== found.rev) return setStatus("受け取った中身の印が合わない");
        const received = parsePayload(plain.plain);
        if (!received) return setStatus("受け取った形が違う");
        const keys = applyReceived(received, mireiTarget);
        settings.store.rev = found.rev;
        settings.store.lastSync = Date.now();
        pcSyncState.received++;
        pcSyncState.last = keys.length ? `${keys.join(", ")}（${found.host}）` : `同じだった（${found.host}）`;
        if (keys.length) showToast({ title: "PC から Mirei AI の設定を受け取りました", body: describeChanges(keys) });
        setStatus("最新");
    } catch (err) {
        log("warn", "PC と同期: うまくいきませんでした", err);
        setStatus(`うまくいかなかった（${String((err as Error)?.message ?? err).slice(0, 80)}）`);
    } finally {
        pcSyncState.running = false;
        changed();
    }
}

function timeText(ms: number) {
    if (!ms) return "まだ";
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function SyncPanel() {
    const React = getReact();
    const { View, Text, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        listeners.add(rerender);
        return () => { listeners.delete(rerender); };
    }, []);
    const code = normalizeCode(settings.store.code);
    const line = (label: string, value: string) => h(Text, { style: { color: COLORS.muted, fontSize: 13, marginTop: 4 } }, `${label}：`, h(Text, { style: { color: COLORS.text } }, value));
    return h(View, { style: { paddingVertical: 4 } },
        h(Text, { style: { color: COLORS.text, fontSize: 14, lineHeight: 20 } },
            "Windows 版 Nexcord の Mirei AI の設定（API キー・モデル・順番など）を、同じ Wi-Fi の PC から自動で受け取ります。合言葉で暗号化したものだけが Wi-Fi を通るので、ほかの機器には読めません。"),
        line("合言葉", code ? `${formatCode(code).slice(0, 4)}-••••-••••-••••` : "まだ入っていません（下の欄に入れてください）"),
        line("状態", pcSyncState.status),
        line("PC", settings.store.host || "まだ見つけていない"),
        line("最後に受け取ったとき", timeText(settings.store.lastSync)),
        h(Pressable, {
            onPress: () => { void syncNow("manual"); },
            disabled: !code || pcSyncState.running,
            accessibilityRole: "button",
            style: { alignSelf: "flex-start", marginTop: 10, opacity: !code || pcSyncState.running ? 0.45 : 1 }
        }, h(View, { style: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: COLORS.accent } },
            h(Text, { style: { color: "#ffffff", fontSize: 14, fontWeight: "700" } }, pcSyncState.running ? "同期しています…" : "今すぐ同期"))),
        h(Text, { style: { color: COLORS.muted, fontSize: 12, lineHeight: 17, marginTop: 8 } },
            "PC で API キーを消しても、iPhone のキーは消えません（空の値は受け取りません）。モデル名は、PC で変えたときだけ受け取ります。"));
}

let appStateSub: { remove?(): void; } | null = null;
let lastCheck = 0;
let startTimer: ReturnType<typeof setTimeout> | undefined;
let active = false;
let removeLoginLayer: (() => void) | null = null;

function onAppState(next: string) {
    if (next !== "active" || !active) return;
    const now = Date.now();
    if (now - lastCheck < RECHECK_MS) return;
    lastCheck = now;
    void syncNow("auto");
}

function watchAppState(appState: any) {
    if (!active || appStateSub || typeof appState?.addEventListener !== "function") return;
    try {
        appStateSub = appState.addEventListener("change", onAppState);
    } catch (err) {
        log("warn", "PC と同期: アプリの状態を見張れませんでした", err);
    }
}

export function pcSyncReport() {
    return `${pcSyncState.status}（PC ${settings.store.host || "-"}・聞いた ${pcSyncState.checks} 回・受け取った ${pcSyncState.received} 回・探した ${pcSyncState.scans} 回・最後 ${pcSyncState.last || "-"}）`;
}

export default definePlugin({
    name: NAME,
    description: "Windows 版 Nexcord から、Mirei AI の設定（API キーなど）を同じ Wi-Fi で自動で受け取ります。パスキーや二段階認証が通らないときは、ログイン画面の「PC でログイン」から PC 経由でログインできます。最初に一度だけ、Windows 版に出る合言葉を入れます",
    note: "Windows 版 Nexcord の「iPhone と同期」のプラグインを有効にすると、合言葉が出ます。外のサーバーは使わず、合言葉で暗号化したものだけが Wi-Fi を通ります。初めてのとき、iPhone に「ローカルネットワーク」の許可の確認が出たら、許可してください",
    enabledByDefault: true,
    settings,
    start() {
        active = true;
        // パスキーや二段階認証が通らないとき、PC からログインを受け取る入口（ログインしていないときだけ出る）
        setLoginStore(settings.store as unknown as LoginStore);
        removeLoginLayer = addOverlayLayer("PcLogin", PcLoginLayer);
        setStatus(normalizeCode(settings.store.code) ? "待っている" : "合言葉が入っていない");
        waitFor(byProps("addEventListener", "currentState"), watchAppState);
        // 起動の直後は Discord の読み込みで忙しいので、少し待ってから聞く
        startTimer = setTimeout(() => {
            lastCheck = Date.now();
            void syncNow("auto");
        }, 6000);
    },
    stop() {
        active = false;
        removeLoginLayer?.();
        removeLoginLayer = null;
        setLoginStore(null);
        clearTimeout(startTimer);
        try { appStateSub?.remove?.(); } catch { }
        appStateSub = null;
        setStatus("止まっている");
    }
});

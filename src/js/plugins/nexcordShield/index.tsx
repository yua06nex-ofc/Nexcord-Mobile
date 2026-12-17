/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordShield の移植。
 * 設定（一緒に使うと安心な保護の一覧・トークンの送信を止める・危ないリンクの警告・自分のメッセージも調べる）は Windows 版と同じ。
 * トークンの送信を止める部分は同じ（送信と編集の両方）。
 * Windows 版はメッセージの下に警告を出すが、iOS ではメッセージをネイティブ側で描くので、その場所に出せない。
 * 代わりに、次の 2 つで警告する：
 *   ・見ているチャンネルに危ないリンクのメッセージが届いたら、画面の上の帯で知らせる
 *   ・危ないリンクを開こうとしたら、開く前に確かめる（Discord のリンクを開く処理と React Native の Linking を包む）
 * 判定は scan.ts（Windows 版と同じ規則）。
 */

import { addPreEditListener, addPreSendListener } from "../../api/messageEvents";
import { definePluginSettings } from "../../api/options";
import { instead } from "../../api/patcher";
import { definePlugin, isRunning, type PluginDef, startPlugin } from "../../api/plugins";
import { getSettings, onSettingsChange, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { showNativeAlert } from "../../native/modules";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { plugins } from "..";
import { scanText, type Threat, threatLines, TOKEN_RE, WARNING_TITLE } from "./scan";

/** 一緒に使うと安心な保護（Windows 版の GUARD_PLUGINS と同じ並び。文言は shield.guard.*） */
const GUARDS = [
    { name: "NoTrack", label: "Discord の分析データ送信を止める" },
    { name: "ClearURLs", label: "リンクから追跡用パラメータを取り除く" },
    { name: "AnonymiseFileNames", label: "送るファイルの名前を匿名にする" }
];

/** iOS 版にあるものだけを並べる（Windows 版も、入っているプラグインだけを出す） */
function availableGuards() {
    let list: readonly PluginDef[] = [];
    // プラグインの一覧（plugins/index.ts）は、このファイルを読み込んだあとにできるので、描くときに読む
    try { list = plugins ?? []; } catch { }
    return GUARDS.flatMap(guard => {
        const plugin = list.find(p => p.name === guard.name);
        return plugin ? [{ plugin, label: guard.label }] : [];
    });
}

function isEnabled(plugin: PluginDef) {
    return getSettings().plugins[plugin.name]?.enabled ?? !!plugin.enabledByDefault;
}

/** 一緒に使うと安心な保護の一覧（Windows 版の GuardStatus） */
function GuardStatus() {
    const React = getReact();
    const { View, Text, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onSettingsChange(() => rerender()), []);
    return (
        <View>
            <Text style={{ color: COLORS.muted, fontSize: 13 }}>Nexcord Shield と一緒に使うと安心なプライバシー保護です。</Text>
            {availableGuards().map(({ plugin, label }) => {
                const enabled = isEnabled(plugin);
                return h(View, { key: plugin.name, style: { flexDirection: "row", alignItems: "center", marginTop: 8 } },
                    <Text style={{ color: enabled ? "#3ba55c" : COLORS.danger, fontSize: 13, fontWeight: "700", width: 36 }}>{enabled ? "オン" : "オフ"}</Text>,
                    <Text style={{ flex: 1, color: COLORS.text, fontSize: 14 }}>{label}</Text>,
                    enabled ? null : h(Pressable, {
                        onPress: () => {
                            updateSettings(s => { s.plugins[plugin.name] = { ...s.plugins[plugin.name], enabled: true }; });
                            if (!isRunning(plugin.name)) startPlugin(plugin);
                            rerender();
                        },
                        hitSlop: 6
                    }, <View style={{ borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: COLORS.accent }}>
                        <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "700" }}>有効にする</Text>
                    </View>)
                );
            })}
        </View>
    );
}

const settings = definePluginSettings({
    status: {
        type: "component",
        label: "一緒に使う保護",
        component: GuardStatus
    },
    tokenGuard: {
        type: "boolean",
        label: "トークンの送信を止める",
        description: "アカウントのトークンを含むメッセージの送信を止める。",
        default: true
    },
    linkWarnings: {
        type: "boolean",
        label: "危ないリンクを警告する",
        description: "フィッシングや偽の Nitro ギフトらしいリンクがあるメッセージの下に警告を表示する。（iOS では、見ているチャンネルに届いたときの帯と、開く前の確認で知らせます）",
        default: true
    },
    warnOwnMessages: {
        type: "boolean",
        label: "自分のメッセージも調べる",
        description: "自分のメッセージのリンクもチェックする。",
        default: false,
        disabled: () => getSettings().plugins.NexcordShield?.linkWarnings === false
    }
});

/** 診断に出す様子 */
export const shieldState = {
    status: "止まっている",
    dispatcher: "未発見",
    openURL: "未発見",
    linking: "未発見",
    tokenBlocked: 0,
    linkToasts: 0,
    linkConfirms: 0
};

interface AlertButton { text: string; style?: "cancel" | "destructive" | "default"; onPress?: () => void; }

/** 確かめの画面を出す（React Native の Alert、なければ iOS のアラート）。出せなければ false */
function showAlert(title: string, body: string, buttons: AlertButton[]) {
    try {
        const Alert = find(byProps("alert", "prompt"));
        if (typeof Alert?.alert === "function") {
            Alert.alert(title, body, buttons);
            return true;
        }
    } catch { }
    try {
        return showNativeAlert(title, body, buttons.map(b => b.text), index => {
            try { buttons[index]?.onPress?.(); } catch { }
        });
    } catch {
        return false;
    }
}

/**
 * トークンらしい文字列を含むなら送信を止める（Windows 版の blockTokenLeak と同じ）。
 * Shield を入れ直すと、送信前の処理の順が TalkInReverse より後ろになることがあるので、逆さまにした文も調べる。
 */
export function shouldBlock(content: string) {
    return settings.store.tokenGuard && (TOKEN_RE.test(content) || TOKEN_RE.test(Array.from(content).reverse().join("")));
}

function blockTokenLeak(content: unknown) {
    if (typeof content !== "string" || !shouldBlock(content)) return undefined;
    shieldState.tokenBlocked++;
    const title = "送信を止めました";
    const body = "このメッセージにはアカウントのトークンらしき文字列が含まれています。トークンを渡すとアカウントを乗っ取られるので、誰にも送らないでください。";
    if (!showAlert(title, body, [{ text: "わかりました" }])) showToast({ title, body });
    return { cancel: true };
}

// ---- 危ないリンクを開く前の確認 ----

/** 「開く」を選んだホスト。少しの間だけ、同じホストを確かめずに通す（Discord の処理の中で Linking が続けて呼ばれるため） */
const allowed = new Map<string, number>();
const ALLOW_MS = 10_000;

function isAllowedNow(threats: Threat[]) {
    const now = Date.now();
    for (const [host, until] of allowed) if (until < now) allowed.delete(host);
    return threats.every(t => allowed.has(t.host));
}

/** リンクを開く関数を包む。危ないリンクなら、開く前に確かめる */
function guardOpen(args: any[], original: (...a: any[]) => any) {
    const url = args[0];
    if (!settings.store.linkWarnings || typeof url !== "string" || !/^https?:\/\//i.test(url)) return original(...args);
    let threats: Threat[];
    try {
        threats = scanText(url);
    } catch {
        return original(...args);
    }
    if (!threats.length || isAllowedNow(threats)) return original(...args);

    shieldState.linkConfirms++;
    const open = () => {
        for (const t of threats) allowed.set(t.host, Date.now() + ALLOW_MS);
        try { original(...args); } catch (err) { log("warn", "Nexcord Shield: リンクを開けませんでした", err); }
    };
    const shown = showAlert(WARNING_TITLE, `${threatLines(threats)}\n\nこのリンクを開きますか？`, [
        { text: "やめる", style: "cancel" },
        { text: "開く", style: "destructive", onPress: open }
    ]);
    if (!shown) {
        // 確かめられないときは止めずに開き、帯で知らせる（Windows 版も警告だけで止めはしない）
        showToast({ title: WARNING_TITLE, body: threatLines(threats) });
        return original(...args);
    }
    return Promise.resolve(false);
}

// ---- 見ているチャンネルに届いたメッセージの警告 ----

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;
const warned = new Set<string>();

function rememberWarned(id: string) {
    warned.add(id);
    if (warned.size > 300) warned.delete(warned.values().next().value as string);
}

function checkMessage(payload: any) {
    if (!settings.store.linkWarnings || payload?.optimistic) return;
    const message = payload?.message;
    const content = message?.content;
    if (typeof content !== "string" || !content.includes("http")) return;
    const id = typeof message.id === "string" ? message.id : undefined;
    if (id && warned.has(id)) return;
    const channelId = payload.channelId ?? message.channel_id;
    if (!channelId || store("SelectedChannelStore")?.getChannelId?.() !== channelId) return;
    const authorId = message.author?.id;
    if (!settings.store.warnOwnMessages && authorId && authorId === store("UserStore")?.getCurrentUser?.()?.id) return;
    const threats = scanText(content);
    if (!threats.length) return;
    if (id) rememberWarned(id);
    shieldState.linkToasts++;
    showToast({ title: WARNING_TITLE, body: threatLines(threats) });
}

function onMessage(payload: any) {
    try {
        checkMessage(payload);
    } catch (err) {
        // Discord の出来事の処理の中なので、例外を外へ出さない
        log("warn", "Nexcord Shield: メッセージの確認でエラーが出ました", err);
    }
}

const EVENTS = ["MESSAGE_CREATE", "MESSAGE_UPDATE"];
let dispatcher: any;
let active = false;
const offs: (() => void)[] = [];

export default definePlugin({
    name: "NexcordShield",
    description: "アカウントを守ります。トークンの誤送信を止め、フィッシングリンクや偽の Nitro ギフトを警告します。",
    note: "Windows 版はメッセージの下に警告を出しますが、iOS 版はメッセージをネイティブ側で描くため、見ているチャンネルに危ないリンクが届いたときに画面の上の帯で知らせ、危ないリンクを開く前に確かめます。前から残っているメッセージには帯は出ません",
    enabledByDefault: true,
    settings,
    start() {
        active = true;
        shieldState.status = "動いている";
        offs.push(addPreSendListener((_, msg) => blockTokenLeak(msg.content)));
        offs.push(addPreEditListener((_c, _m, msg) => blockTokenLeak(msg.content)));

        offs.push(waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), d => {
            if (!active || dispatcher) return;
            try {
                for (const event of EVENTS) d.subscribe(event, onMessage);
                dispatcher = d;
                shieldState.dispatcher = "つないだ";
            } catch (err) {
                shieldState.dispatcher = "つなげず";
                log("warn", "Nexcord Shield: Discord の出来事につなげませんでした", err);
            }
        }));
        // Discord のリンクを開く処理（openURL と openDeeplink を持つもの）
        offs.push(waitFor(byProps("openURL", "openDeeplink"), links => {
            if (!active) return;
            try {
                offs.push(instead(links, "openURL", guardOpen));
                shieldState.openURL = "組み込み済み";
            } catch (err) {
                shieldState.openURL = "組み込めず";
                log("warn", "Nexcord Shield: リンクを開く処理に組み込めませんでした", err);
            }
        }));
        // React Native の Linking（Discord の処理を通らずに開くとき）
        offs.push(waitFor(byProps("openURL", "canOpenURL"), linking => {
            if (!active) return;
            try {
                offs.push(instead(linking, "openURL", guardOpen));
                shieldState.linking = "組み込み済み";
            } catch (err) {
                shieldState.linking = "組み込めず";
                log("warn", "Nexcord Shield: Linking に組み込めませんでした", err);
            }
        }));
    },
    stop() {
        active = false;
        offs.splice(0).forEach(off => { try { off(); } catch { } });
        try { for (const event of EVENTS) dispatcher?.unsubscribe?.(event, onMessage); } catch { }
        dispatcher = undefined;
        allowed.clear();
        warned.clear();
        shieldState.status = "止まっている";
        shieldState.dispatcher = "未発見";
        shieldState.openURL = "未発見";
        shieldState.linking = "未発見";
    }
});

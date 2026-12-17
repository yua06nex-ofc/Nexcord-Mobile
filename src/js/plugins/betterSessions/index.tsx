/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/betterSessions（Vencord, GPL-3.0-or-later）の移植。
 * ログインしている端末（セッション）に自分で名前を付け、正確な日時を見て、新しいログインを知らせる。
 * Windows 版は Discord の「デバイス」の画面を書き換える。iOS 版はその画面の部品を書き換えられないので、
 * このプラグインのページに端末の一覧を出す（一覧は Windows 版と同じく Discord の API の /auth/sessions から読む）。
 * 新しいログインは、Windows 版のパソコンの通知の代わりに、画面の上の帯で知らせる。
 */

import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { getSettings, onSettingsChange, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { shouldPauseWork } from "../../power";
import { openSettings } from "../../ui/overlay";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { defaultSessionName, diffSessions, formatSessionTime, markAllSeen, osColor, readSaved, readSessions, type SavedSessions, type Session, sessionTitle } from "./sessions";

const NAME = "BetterSessions";

export const settings = definePluginSettings({
    backgroundCheck: {
        type: "boolean",
        label: "新しいログインを定期的に確かめる",
        description: "Discord を開いている間、決まった間隔で新しいログインを確かめ、見つけたら画面の上の帯で知らせます",
        default: false,
        onChange: () => schedule()
    },
    checkInterval: {
        type: "number",
        label: "確かめる間隔（分）",
        default: 20,
        min: 1,
        max: 1440,
        disabled: () => getSettings().plugins[NAME]?.backgroundCheck !== true,
        onChange: () => schedule()
    }
});

export const betterSessionsState = { status: "止まっている", api: "まだ調べていない", lastCheck: "まだ", sessions: 0, found: 0 };

// ---- 保存（Windows 版の DataStore の代わりに、Nexcord の設定にアカウントごとに入れる） ----

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;

function myId(): string | undefined {
    try { return store("UserStore")?.getCurrentUser?.()?.id; } catch { return undefined; }
}

function savedFor(userId: string): { saved: SavedSessions; exists: boolean; } {
    const all = getSettings().plugins[NAME]?.saved as Record<string, unknown> | undefined;
    const value = all && typeof all === "object" ? all[userId] : undefined;
    return { saved: readSaved(value), exists: !!value && typeof value === "object" };
}

function writeSaved(userId: string, saved: SavedSessions) {
    updateSettings(s => {
        const prev = s.plugins[NAME]?.saved;
        const all = prev && typeof prev === "object" ? { ...(prev as Record<string, unknown>) } : {};
        all[userId] = saved;
        s.plugins[NAME] = { ...s.plugins[NAME], saved: all };
    });
}

// ---- Discord の API ----

/** Discord の API を呼ぶ仕組み（Windows 版の RestAPI） */
function restApi(): { get: (options: Record<string, unknown>) => Promise<any>; } | undefined {
    const candidates: [string, () => any][] = [
        ["getAPIBaseURL", () => find(byProps("getAPIBaseURL", "get"))],
        ["get/post/put/patch/del", () => find(byProps("get", "post", "put", "patch", "del"))],
        ["HTTP", () => find(byProps("HTTP"))?.HTTP]
    ];
    for (const [label, get] of candidates) {
        try {
            const api = get();
            if (typeof api?.get === "function") {
                betterSessionsState.api = label;
                return api;
            }
        } catch { }
    }
    betterSessionsState.api = "見つからない";
    return undefined;
}

function sessionsEndpoint(): string {
    try {
        const value = find(byProps("Endpoints"))?.Endpoints?.AUTH_SESSIONS;
        if (typeof value === "string" && value.startsWith("/")) return value;
    } catch { }
    return "/auth/sessions";
}

/** 端末の一覧を取る。API が使えなければ、Discord が覚えている一覧（デバイスの画面を開いたことがあれば）を使う */
async function fetchSessions(): Promise<Session[] | null> {
    const api = restApi();
    if (api) {
        try {
            const res = await api.get({ url: sessionsEndpoint() });
            const sessions = readSessions(res?.body ?? res);
            if (sessions.length) return sessions;
        } catch (err) {
            log("warn", "BetterSessions: 端末の一覧を取れませんでした", err);
        }
    }
    try {
        const list = store("AuthSessionsStore")?.getSessions?.();
        const sessions = readSessions({ user_sessions: list });
        if (sessions.length) {
            betterSessionsState.api = "AuthSessionsStore";
            return sessions;
        }
    } catch { }
    return null;
}

let lastSessions: Session[] = [];
let lastFetched = 0;
let checking: Promise<Session[] | null> | null = null;
let active = false;
const listeners = new Set<() => void>();

function emit() {
    for (const l of listeners) {
        try { l(); } catch { }
    }
}

/** 新しいログインを確かめる（Windows 版の checkNewSessions） */
function checkNewSessions(): Promise<Session[] | null> {
    if (checking) return checking;
    const job = (async (): Promise<Session[] | null> => {
        try {
            const me = myId();
            if (!me) return null;
            const sessions = await fetchSessions();
            if (!sessions || !active) return null;
            lastSessions = sessions;
            lastFetched = Date.now();
            betterSessionsState.sessions = sessions.length;
            betterSessionsState.lastCheck = formatSessionTime(new Date());

            const { saved, exists } = savedFor(me);
            const { next, fresh } = diffSessions(saved, sessions, !exists);
            writeSaved(me, next);
            betterSessionsState.found += fresh.length;
            for (const session of fresh) {
                const info = session.client_info;
                showToast({
                    title: "新しいログインがあります",
                    body: `${info.os} · ${info.platform} · ${info.location}`,
                    onPress: () => openSettings()
                });
            }
            return sessions;
        } catch (err) {
            log("error", "BetterSessions: 新しいログインを確かめられませんでした", err);
            return null;
        }
    })();
    checking = job;
    // すぐ終わった場合も含めて、終わったら「確かめ中」を外す
    const done = () => {
        if (checking === job) checking = null;
        emit();
    };
    job.then(done, done);
    emit();
    return job;
}

// ---- 確かめる時機 ----

let timer: ReturnType<typeof setInterval> | undefined;
let firstCheck: ReturnType<typeof setTimeout> | undefined;
let dispatcher: any;
let cancelWait: (() => void) | undefined;

/** 定期的に確かめる時計を、設定に合わせて作り直す */
function schedule(): void {
    if (timer) clearInterval(timer);
    timer = undefined;
    if (!active || !settings.store.backgroundCheck) return;
    const minutes = Math.max(1, settings.store.checkInterval || 20);
    // 節電中（裏にいる間・低電力モード）は通信しない。戻ってつながり直したときに onConnectionOpen で確かめる
    timer = setInterval(() => { if (!shouldPauseWork()) void checkNewSessions(); }, minutes * 60 * 1000);
}

/** つながったとき（起動したとき・つなぎ直したとき）に確かめる。続けて確かめすぎないよう 10 分あける */
function onConnectionOpen() {
    if (Date.now() - lastFetched < 10 * 60 * 1000) return;
    clearTimeout(firstCheck);
    firstCheck = setTimeout(() => void checkNewSessions(), 5000);
}

// ---- プラグインのページ ----

function SmallLink(props: { label: string; onPress: () => void; danger?: boolean; }) {
    const { Pressable, Text } = getReactNative();
    return h(Pressable, { onPress: props.onPress, hitSlop: 8, style: { marginRight: 14 } },
        <Text style={{ color: props.danger ? COLORS.danger : COLORS.accent, fontSize: 13, fontWeight: "600" }}>{props.label}</Text>);
}

function RenameBox(props: { initial: string; placeholder: string; onSave: (name: string) => void; onCancel: () => void; }) {
    const React = getReact();
    const { View, TextInput } = getReactNative();
    const [text, setText] = React.useState(props.initial);
    return (
        <View style={{ marginTop: 6 }}>
            {TextInput ? h(TextInput, {
                value: text,
                onChangeText: setText,
                placeholder: props.placeholder,
                placeholderTextColor: COLORS.muted,
                autoFocus: true,
                maxLength: 64,
                onSubmitEditing: () => props.onSave(text.trim()),
                style: { color: COLORS.text, fontSize: 14, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border }
            }) : null}
            <View style={{ flexDirection: "row", marginTop: 8 }}>
                <SmallLink label="保存" onPress={() => props.onSave(text.trim())} />
                {props.initial ? <SmallLink label="名前を消す" danger onPress={() => props.onSave("")} /> : null}
                <SmallLink label="やめる" onPress={props.onCancel} />
            </View>
        </View>
    );
}

function SessionRow(props: { session: Session; saved: SavedSessions; first: boolean; editing: boolean; onEdit: () => void; onRename: (name: string) => void; onCancel: () => void; }) {
    const { View, Text } = getReactNative();
    const { session, saved } = props;
    const info = session.client_info;
    const isNew = !saved[session.id_hash] || saved[session.id_hash].isNew;
    const color = osColor(info.os) || COLORS.accent;
    const time = formatSessionTime(session.approx_last_used_time);
    return (
        <View style={{ flexDirection: "row", paddingVertical: 10, borderTopWidth: props.first ? 0 : 1, borderTopColor: COLORS.border }}>
            <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: color }}>
                <Text style={{ color: "#ffffff", fontSize: 15, fontWeight: "800" }}>{(info.os || "?").slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, marginLeft: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text numberOfLines={1} style={{ flexShrink: 1, color: COLORS.text, fontSize: 15, fontWeight: "600" }}>{sessionTitle(session, saved)}</Text>
                    {isNew ? <View style={{ marginLeft: 6, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: COLORS.danger }}>
                        <Text style={{ color: "#ffffff", fontSize: 10, fontWeight: "800" }}>NEW</Text>
                    </View> : null}
                </View>
                <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 1 }}>{[info.location, time ? `最後に使った日時 ${time}` : ""].filter(Boolean).join(" · ")}</Text>
                {props.editing
                    ? <RenameBox initial={saved[session.id_hash]?.name ?? ""} placeholder={defaultSessionName(info)} onSave={props.onRename} onCancel={props.onCancel} />
                    : <View style={{ flexDirection: "row", marginTop: 4 }}><SmallLink label="名前を変える" onPress={props.onEdit} /></View>}
            </View>
        </View>
    );
}

function SessionsPage() {
    const React = getReact();
    const { View, Text, ActivityIndicator } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    const [editing, setEditing] = React.useState<string | null>(null);
    React.useEffect(() => {
        listeners.add(rerender);
        const off = onSettingsChange(rerender);
        // 1 分以上前の一覧なら、開いたときに取り直す
        if (Date.now() - lastFetched > 60 * 1000) void checkNewSessions();
        return () => {
            listeners.delete(rerender);
            off();
            // ページを離れたら、見たことにして「NEW」を消す（Windows 版は設定を閉じたときに消す）
            const me = myId();
            if (me) {
                const { saved, exists } = savedFor(me);
                if (exists) writeSaved(me, markAllSeen(saved));
            }
        };
    }, []);
    const me = myId();
    const saved = me ? savedFor(me).saved : {};
    const busy = !!checking;
    const rename = (hash: string, name: string) => {
        if (!me) return;
        const current = savedFor(me).saved;
        writeSaved(me, { ...current, [hash]: { name, isNew: current[hash]?.isNew ?? false } });
        setEditing(null);
    };
    return (
        <View style={{ padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
                <View style={{ flex: 1 }}>
                    <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: "700" }}>ログインしている端末</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 12 }}>
                        {lastFetched ? `${lastSessions.length} 台・${formatSessionTime(new Date(lastFetched))} に確かめました` : "まだ確かめていません"}
                    </Text>
                </View>
                {busy && ActivityIndicator ? <ActivityIndicator color={COLORS.accent} size="small" /> : <SmallLink label="今すぐ確かめる" onPress={() => void checkNewSessions()} />}
            </View>
            {!busy && !lastSessions.length ? <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 10 }}>
                端末の一覧を取れませんでした。Discord の「設定」→「デバイス」を一度開くと、読めることがあります。
            </Text> : null}
            <View style={{ marginTop: 6 }}>
                {lastSessions.map((session, i) => h(SessionRow, {
                    key: session.id_hash,
                    session, saved,
                    first: i === 0,
                    editing: editing === session.id_hash,
                    onEdit: () => setEditing(session.id_hash),
                    onRename: (name: string) => rename(session.id_hash, name),
                    onCancel: () => setEditing(null)
                }))}
            </View>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 10 }}>付けた名前は、この iPhone の Nexcord の中だけで使います（Discord の「デバイス」の画面には出ません）。</Text>
        </View>
    );
}

export default definePlugin({
    name: NAME,
    description: "ログインしている端末に名前を付け、正確な日時を見て、新しいログインを知らせます",
    note: "Windows 版は Discord の「デバイス」の画面を書き換えますが、iOS 版はこのページに端末の一覧を出します（付けた名前はこのページだけで使います）。新しいログインは、Discord を開いている間だけ画面の上の帯で知らせます。初めて使うときは、今ある端末を覚えるだけで知らせません",
    settings,
    Page: SessionsPage,
    start() {
        active = true;
        betterSessionsState.status = "Discord の出来事を待っています";
        cancelWait = waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), d => {
            if (!active || dispatcher) return;
            dispatcher = d;
            d.subscribe("CONNECTION_OPEN", onConnectionOpen);
            betterSessionsState.status = "動いている";
            // もうログインしていれば（あとからプラグインをオンにしたとき）、すぐ確かめる
            if (myId()) onConnectionOpen();
        });
        schedule();
    },
    stop() {
        active = false;
        cancelWait?.();
        cancelWait = undefined;
        try { dispatcher?.unsubscribe?.("CONNECTION_OPEN", onConnectionOpen); } catch { }
        dispatcher = undefined;
        clearTimeout(firstCheck);
        firstCheck = undefined;
        schedule();
        betterSessionsState.status = "止まっている";
    }
});

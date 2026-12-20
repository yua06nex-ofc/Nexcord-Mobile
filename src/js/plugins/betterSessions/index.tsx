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
import { COLORS, withAlpha } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { clientLabel, defaultSessionName, deviceLabel, diffSessions, formatSessionDate, formatSessionTime, markAllSeen, osColor, readSaved, readSessions, relativeTime, type SavedSessions, type Session, sortSessions } from "./sessions";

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
function restApi(): { get: (options: Record<string, unknown>) => Promise<any>; post?: (options: Record<string, unknown>) => Promise<any>; } | undefined {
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

/** いまの端末（この iPhone のログイン）の id_hash。Discord が READY で受け取って覚えている */
function currentHash(): string | undefined {
    try {
        const found = find(byProps("getAuthSessionIdHash")) as Record<string, any> | undefined;
        const value = found?.getAuthSessionIdHash?.();
        return typeof value === "string" && value ? value : undefined;
    } catch {
        return undefined;
    }
}

/** ほかの端末をログアウトする（Discord の「デバイス」の画面と同じ API）。できたら true */
async function logOutSession(hash: string): Promise<{ ok: boolean; error?: string; }> {
    const api = restApi();
    if (typeof api?.post !== "function") return { ok: false, error: "Discord の API が見つかりませんでした" };
    try {
        await api.post({ url: `${sessionsEndpoint()}/logout`, body: { session_id_hashes: [hash] } });
        lastSessions = lastSessions.filter(s => s.id_hash !== hash);
        emit();
        return { ok: true };
    } catch (err: any) {
        const status = err?.status ?? err?.statusCode;
        log("warn", "BetterSessions: ログアウトできませんでした", status);
        return { ok: false, error: status === 401 || status === 403 ? "本人の確かめ（二段階認証など）が必要でした" : `うまくいきませんでした${status ? `（${status}）` : ""}` };
    }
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

/** カードの下の押せるボタン（枠つき） */
function CardButton(props: { label: string; onPress: () => void; danger?: boolean; }) {
    const { Pressable, Text } = getReactNative();
    const color = props.danger ? COLORS.danger : COLORS.text;
    return h(Pressable, {
        onPress: props.onPress,
        hitSlop: 6,
        style: ({ pressed }: { pressed: boolean; }) => ({
            marginRight: 8, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16,
            borderWidth: 1, borderColor: props.danger ? withAlpha(COLORS.danger, 0.5) : COLORS.border,
            backgroundColor: pressed ? withAlpha(color, 0.12) : "transparent"
        })
    }, <Text style={{ color, fontSize: 13, fontWeight: "700" }}>{props.label}</Text>);
}

function Badge(props: { label: string; color: string; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ marginRight: 6, marginTop: 8, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, backgroundColor: withAlpha(props.color, 0.22) }}>
            <Text style={{ color: props.color, fontSize: 12, fontWeight: "800" }}>{props.label}</Text>
        </View>
    );
}

function RenameBox(props: { initial: string; placeholder: string; onSave: (name: string) => void; onCancel: () => void; }) {
    const React = getReact();
    const { View, TextInput } = getReactNative();
    const [text, setText] = React.useState(props.initial);
    return (
        <View style={{ marginTop: 10 }}>
            {TextInput ? h(TextInput, {
                value: text,
                onChangeText: setText,
                placeholder: props.placeholder,
                placeholderTextColor: COLORS.muted,
                autoFocus: true,
                maxLength: 64,
                returnKeyType: "done",
                onSubmitEditing: () => props.onSave(text.trim()),
                style: { color: COLORS.text, fontSize: 15, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.accent, backgroundColor: withAlpha(COLORS.text, 0.04) }
            }) : null}
            <View style={{ flexDirection: "row", marginTop: 10 }}>
                <CardButton label="保存" onPress={() => props.onSave(text.trim())} />
                {props.initial ? <CardButton label="元の名前に戻す" onPress={() => props.onSave("")} /> : null}
                <CardButton label="やめる" onPress={props.onCancel} />
            </View>
        </View>
    );
}

interface RowProps {
    session: Session;
    saved: SavedSessions;
    current: boolean;
    editing: boolean;
    onEdit: () => void;
    onRename: (name: string) => void;
    onCancel: () => void;
    onLogOut: () => void;
}

/** 端末 1 台のカード（ChatGPT の「有効なセッション」のように、端末・アプリ・日時・場所・印を並べる） */
function SessionCard(props: RowProps) {
    const { View, Text, Pressable } = getReactNative();
    const { session, saved } = props;
    const info = session.client_info;
    const own = saved[session.id_hash]?.name ?? "";
    const isNew = !props.current && (!saved[session.id_hash] || saved[session.id_hash].isNew);
    const color = osColor(info.os) || COLORS.accent;
    const date = formatSessionDate(session.approx_last_used_time);
    const ago = relativeTime(session.approx_last_used_time);
    const device = deviceLabel(info);
    return (
        <View style={{ marginTop: 12, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: props.current ? withAlpha(COLORS.accent, 0.55) : COLORS.border, backgroundColor: withAlpha(COLORS.text, 0.035) }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
                <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: withAlpha(color, 0.9) }}>
                    <Text style={{ color: "#ffffff", fontSize: 17, fontWeight: "900" }}>{device.slice(0, 1).toUpperCase()}</Text>
                </View>
                {h(Pressable, { onPress: props.onEdit, style: { flex: 1, marginLeft: 12 }, accessibilityRole: "button", accessibilityHint: "名前を変えます" },
                    <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 18, fontWeight: "800" }}>{own || `${device} · ${info.os || "不明"}`}</Text>,
                    own ? <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 12, marginTop: 1 }}>{`${device} · ${info.os || "不明"}`}</Text> : null)}
            </View>
            <Text style={{ color: COLORS.muted, fontSize: 14, marginTop: 10 }}>{clientLabel(info.platform)}</Text>
            {date ? <Text style={{ color: COLORS.muted, fontSize: 14, marginTop: 3 }}>{`${date}${ago ? `（${ago}）` : ""}`}</Text> : null}
            {info.location ? <Text style={{ color: COLORS.muted, fontSize: 14, marginTop: 3 }}>{info.location}</Text> : null}
            {props.current || isNew || own ? <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {props.current ? <Badge label="この端末" color={COLORS.accent} /> : null}
                {isNew ? <Badge label="新しいログイン" color={COLORS.danger} /> : null}
                {own ? <Badge label="名前を付けた" color="#8ab4ff" /> : null}
            </View> : null}
            {props.editing
                ? <RenameBox initial={own} placeholder={defaultSessionName(info)} onSave={props.onRename} onCancel={props.onCancel} />
                : <View style={{ flexDirection: "row", marginTop: 12 }}>
                    <CardButton label="名前を変える" onPress={props.onEdit} />
                    {props.current ? null : <CardButton label="ログアウト" danger onPress={props.onLogOut} />}
                </View>}
        </View>
    );
}

function confirmLogOut(title: string, run: () => void) {
    const { Alert } = getReactNative() as any;
    if (typeof Alert?.alert !== "function") return run();
    Alert.alert(`「${title}」をログアウトしますか？`, "その端末の Discord は、もう一度ログインするまで使えなくなります。", [
        { text: "やめる", style: "cancel" },
        { text: "ログアウト", style: "destructive", onPress: run }
    ]);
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
            // ページを離れたら、見たことにして「新しいログイン」の印を消す（Windows 版は設定を閉じたときに消す）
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
    const current = currentHash();
    const list = sortSessions(lastSessions, current);
    const rename = (hash: string, name: string) => {
        if (!me) return;
        const now = savedFor(me).saved;
        writeSaved(me, { ...now, [hash]: { name, isNew: now[hash]?.isNew ?? false } });
        setEditing(null);
        showToast({ title: name ? `「${name}」にしました` : "元の名前に戻しました" });
    };
    const logOut = (session: Session) => {
        const title = saved[session.id_hash]?.name || `${deviceLabel(session.client_info)} · ${session.client_info.os || "不明"}`;
        confirmLogOut(title, () => {
            void logOutSession(session.id_hash).then(result => {
                showToast(result.ok
                    ? { title: "ログアウトしました", body: title }
                    : { title: "ログアウトできませんでした", body: `${result.error ?? ""}。Discord の 設定 → デバイス からログアウトしてください` });
            });
        });
    };
    return (
        <View style={{ padding: 14 }}>
            <Text style={{ color: COLORS.muted, fontSize: 14, lineHeight: 21 }}>
                あなたの Discord にログインしている端末です。知らない端末があれば、ログアウトしてパスワードを変えてください。
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 18 }}>
                <View style={{ flex: 1 }}>
                    <Text style={{ color: COLORS.text, fontSize: 20, fontWeight: "800" }}>ログイン中の端末</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>
                        {lastFetched ? `${lastSessions.length} 台・${formatSessionTime(new Date(lastFetched))} に確かめました` : "まだ確かめていません"}
                    </Text>
                </View>
                {busy && ActivityIndicator ? <ActivityIndicator color={COLORS.accent} size="small" /> : <SmallLink label="今すぐ確かめる" onPress={() => void checkNewSessions()} />}
            </View>
            {!busy && !lastSessions.length ? <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 10 }}>
                端末の一覧を取れませんでした。Discord の「設定」→「デバイス」を一度開くと、読めることがあります。
            </Text> : null}
            {list.map(session => h(SessionCard, {
                key: session.id_hash,
                session, saved,
                current: session.id_hash === current,
                editing: editing === session.id_hash,
                onEdit: () => setEditing(session.id_hash),
                onRename: (name: string) => rename(session.id_hash, name),
                onCancel: () => setEditing(null),
                onLogOut: () => logOut(session)
            }))}
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 14, lineHeight: 18 }}>
                名前は、端末の名前を押しても変えられます。付けた名前は、この iPhone の Nexcord の中だけで使います（Discord の「デバイス」の画面には出ません）。
            </Text>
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

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/timezones（Vencord, GPL-3.0-or-later）の移植。
 * ユーザーごとに時間帯を決めておき、その人の今の時刻を見られるようにする。
 * Windows 版はプロフィールとメッセージの見出しに時刻を出し、右クリックのメニューから時間帯を決める。
 * iOS 版は Discord の画面の部品を書き換えられないので、このプラグインのページで時間帯を決め、今の時刻を一覧で見る。
 * データベース（Windows 版と同じ timezone.creations.works）は、読むことだけできる（登録には Discord のログイン画面が要るため）。
 */

import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { getSettings, onSettingsChange, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find } from "../../metro";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { describeTime, filterTimezones, isValidTimezone, listTimezones, parseDatabaseList, resolveTimezone, systemTimezone, timezoneLabel } from "./time";

const NAME = "Timezones";
const DEFAULT_DATABASE = "https://timezone.creations.works";
const isUrl = (value: string) => /^https?:\/\/[^\s/]+/i.test(value.trim()) || "https:// で始まるアドレスを入れてください。";

/** データベースのオン・オフで灰色にする */
function databaseOff(): boolean {
    return getSettings().plugins[NAME]?.useDatabase !== true;
}

export const settings = definePluginSettings({
    showOwnTimezone: { type: "boolean", label: "自分の時刻も一覧に出す", default: true },
    twentyFourHourFormat: { type: "boolean", label: "24 時間表記で出す", default: false },
    showTimezoneInfo: { type: "boolean", label: "時刻の横に時間帯の名前を出す", default: true },
    showLocalTimezone: { type: "boolean", label: "自分と同じ時間帯でも名前を出す", description: "オフなら「現地」とだけ出します", default: false },
    useDatabase: {
        type: "boolean",
        label: "データベースから時間帯を読む",
        description: "みんなが登録した時間帯の一覧を、下のアドレスから読みます。Windows 版では使う前に許可が要るので、iOS 版も初めはオフです",
        default: false,
        onChange: value => { if (value) void loadDatabase(); }
    },
    preferDatabaseOverLocal: {
        type: "boolean",
        label: "自分で決めた時間帯よりデータベースを優先する",
        default: true,
        disabled: databaseOff
    },
    databaseUrl: {
        type: "string",
        label: "データベースのアドレス",
        default: DEFAULT_DATABASE,
        isValid: isUrl,
        disabled: databaseOff,
        onChange: () => { if (!databaseOff()) void loadDatabase(); }
    }
});

export const timezonesState = { status: "止まっている", database: "使っていない" };

// ---- 保存（Windows 版の DataStore「vencord-timezones」の代わりに、Nexcord の設定に入れる） ----

export function getLocalTimezones(): Record<string, string> {
    const saved = getSettings().plugins[NAME]?.timezones;
    const out: Record<string, string> = {};
    if (saved && typeof saved === "object") {
        for (const [id, tz] of Object.entries(saved as Record<string, unknown>)) {
            if (typeof tz === "string" && tz) out[id] = tz;
        }
    }
    return out;
}

/** その人の時間帯を決める。null なら消す（Windows 版の setUserTimezone） */
export function setUserTimezone(userId: string, timezone: string | null) {
    const next = getLocalTimezones();
    if (timezone) next[userId] = timezone;
    else delete next[userId];
    updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], timezones: next }; });
}

// ---- データベース（読むだけ） ----

let database: Record<string, string | null> = {};
let active = false;
let loading: Promise<boolean> | null = null;
const dbListeners = new Set<() => void>();

/** データベースの一覧を読む（Windows 版の loadDatabaseTimezones と同じく /list を読む） */
export function loadDatabase(): Promise<boolean> {
    if (loading) return loading;
    const base = (settings.store.databaseUrl || DEFAULT_DATABASE).trim().replace(/\/+$/, "");
    timezonesState.database = "読み込み中";
    const emit = () => dbListeners.forEach(l => { try { l(); } catch { } });
    emit();
    const job = (async (): Promise<boolean> => {
        try {
            const res = await fetch(`${base}/list`, { headers: { Accept: "application/json" } });
            if (!res.ok) {
                timezonesState.database = `読み込めませんでした（${res.status}）`;
                return false;
            }
            const list = parseDatabaseList(await res.json());
            // 読み込みの途中でプラグインを止めたら、結果は捨てる
            if (!active) return false;
            database = list;
            timezonesState.database = `${Object.keys(database).length} 人分を読み込みました`;
            return true;
        } catch (err) {
            log("warn", "Timezones: データベースを読み込めませんでした", err);
            timezonesState.database = "読み込めませんでした（つながりません）";
            return false;
        }
    })();
    loading = job;
    // すぐ終わった場合も含めて、終わったら「読み込み中」を外す
    const done = () => {
        if (loading === job) loading = null;
        emit();
    };
    job.then(done, done);
    return job;
}

export function resolveUserTimezone(userId: string): string | null {
    return resolveTimezone(userId, getLocalTimezones(), database, {
        useDatabase: settings.store.useDatabase,
        preferDatabaseOverLocal: settings.store.preferDatabaseOverLocal
    });
}

// ---- Discord の中身 ----

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;

function myId(): string | undefined {
    try { return store("UserStore")?.getCurrentUser?.()?.id; } catch { return undefined; }
}

function locale(): string {
    try {
        const value = find(byProps("getLocale"))?.getLocale?.();
        if (typeof value === "string" && value) return value;
    } catch { }
    return "ja-JP";
}

function userOf(id: string): { name: string; avatar?: string; } {
    try {
        const user = store("UserStore")?.getUser?.(id);
        if (user) {
            const name = user.globalName ?? user.global_name ?? user.username ?? id;
            return { name, avatar: user.avatar ? `https://cdn.discordapp.com/avatars/${id}/${user.avatar}.png?size=64` : undefined };
        }
    } catch { }
    return { name: id };
}

/** 今開いている DM の相手の ID */
function currentDmRecipient(): string | undefined {
    try {
        const channelId = store("SelectedChannelStore")?.getChannelId?.();
        const channel = channelId ? store("ChannelStore")?.getChannel?.(channelId) : undefined;
        if (!channel || channel.type !== 1) return undefined;
        return channel.getRecipientId?.() ?? channel.recipients?.[0] ?? channel.rawRecipients?.[0]?.id;
    } catch {
        return undefined;
    }
}

// ---- プラグインのページ ----

/** 分が変わるたびに描き直す（Windows 版のプロフィールの表示と同じ間隔） */
function useMinuteClock() {
    const React = getReact();
    const [now, setNow] = React.useState(Date.now());
    React.useEffect(() => {
        const current = new Date();
        let interval: ReturnType<typeof setInterval> | undefined;
        const timer = setTimeout(() => {
            setNow(Date.now());
            interval = setInterval(() => setNow(Date.now()), 60000);
        }, (60 - current.getSeconds()) * 1000 + 50 - current.getMilliseconds());
        return () => {
            clearTimeout(timer);
            if (interval) clearInterval(interval);
        };
    }, []);
    return now;
}

function Avatar(props: { uri?: string; name: string; }) {
    const { View, Text, Image } = getReactNative();
    if (props.uri && Image) return h(Image, { source: { uri: props.uri }, style: { width: 36, height: 36, borderRadius: 18 } });
    return (
        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.accent }}>
            <Text style={{ color: "#ffffff", fontSize: 15, fontWeight: "700" }}>{props.name.slice(0, 1).toUpperCase()}</Text>
        </View>
    );
}

function displayOptions() {
    return {
        twentyFourHour: settings.store.twentyFourHourFormat,
        showTimezoneInfo: settings.store.showTimezoneInfo,
        showLocalTimezone: settings.store.showLocalTimezone,
        locale: locale()
    };
}

function Button(props: { label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; }) {
    const { Pressable, Text, View } = getReactNative();
    return h(Pressable, { onPress: props.disabled ? undefined : props.onPress, style: { marginRight: 8, marginTop: 8 } },
        <View style={{
            paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1,
            borderColor: props.primary ? COLORS.accent : props.danger ? COLORS.danger : COLORS.border,
            backgroundColor: props.primary ? COLORS.accent : "transparent", opacity: props.disabled ? 0.45 : 1
        }}>
            <Text style={{ color: props.primary ? "#ffffff" : props.danger ? COLORS.danger : COLORS.text, fontSize: 14, fontWeight: "600" }}>{props.label}</Text>
        </View>);
}

const MAX_SHOWN = 50;

/** 時間帯を選ぶ（Windows 版の SetTimezoneModal） */
function TimezoneEditor(props: { userId: string; onDone: () => void; }) {
    const React = getReact();
    const { View, Text, TextInput, Pressable } = getReactNative();
    const local = getLocalTimezones()[props.userId];
    const [value, setValue] = React.useState<string>(resolveUserTimezone(props.userId) ?? systemTimezone());
    const [query, setQuery] = React.useState("");
    const all = React.useRef<string[] | null>(null);
    if (!all.current) all.current = listTimezones();
    const now = Date.now();
    const found = filterTimezones(all.current, query);
    const user = userOf(props.userId);
    return (
        <View style={{ marginTop: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.accent }}>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>{user.name} の時間帯</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>選んでいるもの: {timezoneLabel(value, now)}</Text>
            {TextInput ? h(TextInput, {
                value: query,
                onChangeText: setQuery,
                placeholder: "探す（例: Tokyo、New_York）",
                placeholderTextColor: COLORS.muted,
                autoCapitalize: "none",
                autoCorrect: false,
                style: { color: COLORS.text, fontSize: 14, marginTop: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border }
            }) : null}
            <View style={{ marginTop: 6 }}>
                {found.slice(0, MAX_SHOWN).map(tz => h(Pressable, { key: tz, onPress: () => setValue(tz), hitSlop: 2 },
                    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 7, paddingHorizontal: 6, borderRadius: 8, backgroundColor: tz === value ? COLORS.accent : "transparent" }}>
                        <Text style={{ flex: 1, color: tz === value ? "#ffffff" : COLORS.text, fontSize: 14 }}>{timezoneLabel(tz, now)}</Text>
                        {tz === value ? <Text style={{ color: "#ffffff", fontSize: 14 }}>✓</Text> : null}
                    </View>))}
                {found.length > MAX_SHOWN ? <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 4 }}>ほかに {found.length - MAX_SHOWN} 件あります。探す欄で絞ってください。</Text> : null}
                {!found.length ? <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 4 }}>見つかりません。</Text> : null}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                <Button label="保存" primary disabled={!isValidTimezone(value)} onPress={() => { setUserTimezone(props.userId, value); props.onDone(); }} />
                {local ? <Button label="時間帯を消す" danger onPress={() => { setUserTimezone(props.userId, null); props.onDone(); }} /> : null}
                <Button label="やめる" onPress={props.onDone} />
            </View>
        </View>
    );
}

function PersonRow(props: { userId: string; timezone: string | null; now: number; me?: boolean; first?: boolean; onPress: () => void; }) {
    const { View, Text, Pressable } = getReactNative();
    const user = userOf(props.userId);
    const shown = props.timezone ? describeTime(props.timezone, props.now, systemTimezone(), displayOptions()) : null;
    const fromDatabase = props.timezone && getLocalTimezones()[props.userId] !== props.timezone;
    return h(Pressable, { onPress: props.onPress, style: ({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.6 : 1 }) },
        <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, borderTopWidth: props.first ? 0 : 1, borderTopColor: COLORS.border }}>
            <Avatar uri={user.avatar} name={user.name} />
            <View style={{ flex: 1, marginLeft: 10 }}>
                <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 15, fontWeight: "600" }}>{user.name}{props.me ? "（自分）" : ""}</Text>
                <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 12 }}>
                    {shown ? `${shown.long}${fromDatabase ? "・データベース" : ""}` : "時間帯が決まっていません"}
                </Text>
            </View>
            <Text style={{ color: shown?.isLocal ? COLORS.muted : COLORS.text, fontSize: 17, fontWeight: "700", marginLeft: 8, fontVariant: ["tabular-nums"] }}>{shown ? shown.label : "—"}</Text>
        </View>);
}

function TimezonesPage() {
    const React = getReact();
    const { View, Text, TextInput } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        dbListeners.add(rerender);
        const off = onSettingsChange(rerender);
        return () => { dbListeners.delete(rerender); off(); };
    }, []);
    const now = useMinuteClock();
    const [editing, setEditing] = React.useState<string | null>(null);
    const [lookup, setLookup] = React.useState("");

    const me = myId();
    const saved = Object.keys(getLocalTimezones()).filter(id => id !== me);
    const people = [...(me && settings.store.showOwnTimezone ? [me] : []), ...saved];
    const dm = currentDmRecipient();
    const lookupId = lookup.trim();
    const validLookup = /^\d{5,25}$/.test(lookupId);

    return (
        <View style={{ padding: 14 }}>
            <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: "700" }}>みんなの今の時刻</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginBottom: 6 }}>押すと時間帯を変えられます。この iPhone の時間帯は {systemTimezone()} です。</Text>
            {people.length ? null : <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 6 }}>まだだれもいません。下で人を追加してください。</Text>}
            {people.map((id, i) => h(View, { key: id },
                h(PersonRow, { userId: id, timezone: id === me ? resolveUserTimezone(id) ?? systemTimezone() : resolveUserTimezone(id), now, me: id === me, first: i === 0, onPress: () => setEditing(editing === id ? null : id) }),
                editing === id ? h(TimezoneEditor, { userId: id, onDone: () => setEditing(null) }) : null))}

            <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: "700", marginTop: 18 }}>人を追加・時刻を調べる</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12 }}>ユーザー ID を入れると、その人の今の時刻を出します。ID は Discord の「開発者モード」をオンにして、長押しのメニューからコピーできます。</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {dm ? <Button label="今の DM の相手" onPress={() => setLookup(dm)} /> : null}
                {me ? <Button label="自分" onPress={() => setLookup(me)} /> : null}
            </View>
            {TextInput ? h(TextInput, {
                value: lookup,
                onChangeText: setLookup,
                placeholder: "ユーザー ID",
                placeholderTextColor: COLORS.muted,
                keyboardType: "number-pad",
                autoCorrect: false,
                style: { color: COLORS.text, fontSize: 14, marginTop: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, fontFamily: "Menlo" }
            }) : null}
            {lookupId && !validLookup ? <Text style={{ color: COLORS.danger, fontSize: 12, marginTop: 4 }}>ユーザー ID は数字だけです。</Text> : null}
            {validLookup ? h(View, { key: lookupId, style: { marginTop: 6 } },
                h(PersonRow, { userId: lookupId, timezone: resolveUserTimezone(lookupId), now, me: lookupId === me, first: true, onPress: () => setEditing(lookupId) }),
                editing === lookupId ? h(TimezoneEditor, { userId: lookupId, onDone: () => { setEditing(null); setLookup(""); } })
                    : <View style={{ flexDirection: "row" }}><Button label={getLocalTimezones()[lookupId] ? "時間帯を変える" : "時間帯を決めて追加"} primary onPress={() => setEditing(lookupId)} /></View>) : null}

            {settings.store.useDatabase ? <View style={{ marginTop: 18 }}>
                <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: "700" }}>データベース</Text>
                <Text style={{ color: COLORS.muted, fontSize: 12 }}>{timezonesState.database}</Text>
                <View style={{ flexDirection: "row" }}>
                    <Button label="読み直す" disabled={timezonesState.database === "読み込み中"} onPress={() => void loadDatabase()} />
                </View>
            </View> : null}
        </View>
    );
}

export default definePlugin({
    name: NAME,
    description: "ユーザーごとに時間帯を決めて、その人の今の時刻を見られます",
    note: "Windows 版はプロフィールとメッセージの見出しに時刻を出しますが、iOS 版は Discord の画面に出せないので、このページの一覧で見ます。右クリックのメニューは、このページの「人を追加」で代わりにします。データベースは読むだけで、自分の時間帯の登録とリセットはできません（登録には Discord のログイン画面が要るため）",
    settings,
    Page: TimezonesPage,
    start() {
        active = true;
        timezonesState.status = "動いている";
        if (settings.store.useDatabase) void loadDatabase();
    },
    stop() {
        active = false;
        timezonesState.status = "止まっている";
        timezonesState.database = "使っていない";
        database = {};
    }
});

/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordProfiles の移植。
 * 今のプラグインと設定をプロファイルとして保存して切り替える。パスフレーズで暗号化して、端末どうしで同期する。
 * 暗号化の形（nexcord-sync v1）は Windows 版と同じなので、Windows 版と iOS 版で行き来できる（crypto.ts）。
 * 書き出しと取り込みの形は snapshot.ts、同期サーバーとのやりとりは sync.ts、一覧の保存先は storage.ts。
 * iOS 版で違うところ：
 *   ・クイック CSS は iOS にないので、書き出しにも取り込みにも含めない（Windows 版の CSS は変わらない）
 *   ・暗号化ファイルは共有シートで書き出し（tweak がないときはクリップボードにコピー）、
 *     読み込みはクリップボードから行う（iOS 版にはファイルを選ぶ画面がないため）
 *   ・取り込みと切り替えのあとは、Discord の再読み込みで反映する（Windows 版の promptToRestart と同じ）
 */

import { plugins } from "..";
import { definePluginSettings } from "../../api/options";
import { definePlugin, type PluginDef } from "../../api/plugins";
import { getSettings, updateSettings } from "../../api/settings";
import { utf8Encode, toBase64 } from "../../lib/encoding";
import { log } from "../../logger";
import { byProps, find } from "../../metro";
import { canShareFile, shareFile } from "../../native/media";
import { copyToClipboard, readClipboard, showNativeAlert } from "../../native/modules";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { reloadDiscord } from "../../ui/ThemeSection";
import { showToast } from "../../ui/toast";
import { decrypt, encrypt } from "./crypto";
import { ensureRandomSource } from "./random";
import { type ApplyResult, applySnapshot, formatTime, makeSnapshot, MIN_PASSPHRASE, NAME_MAX, newProfileId, PREVIOUS_ID, PREVIOUS_NAME, type Profile, removeProfile, renameProfile, SELF, syncFileName, upsertProfile } from "./snapshot";
import { loadProfiles, profilesStorage, saveProfiles } from "./storage";
import { checkUrl, download, syncErrorText, upload } from "./sync";

/** 診断に出す様子 */
export const profilesState = { status: "止まっている", storage: "未確認", random: "未確認", profiles: 0, lastError: "" };

const settings = definePluginSettings({
    profiles: {
        type: "component",
        label: "プロファイル",
        component: ProfilesPanel
    },
    sync: {
        type: "component",
        label: "端末間の同期（暗号化）",
        component: SyncPanel
    },
    syncUrl: {
        type: "string",
        label: "同期先のアドレス",
        description: "自分のサーバーや WebDAV ストレージに置く同期ファイルのアドレス（例: https://dav.example.com/nexcord.nxsync）。空欄ならファイルだけで同期します。",
        default: "",
        placeholder: "https://dav.example.com/nexcord.nxsync",
        isValid: value => !value.trim() || checkUrl(value) ? true : "同期先のアドレスが正しくありません。https:// から始まるアドレスを設定してください。"
    },
    syncUser: {
        type: "string",
        label: "同期サーバーのユーザー名",
        description: "同期サーバーのユーザー名。空欄ならパスワードを Bearer トークンとして送ります。",
        default: ""
    },
    syncPassword: {
        type: "string",
        label: "同期サーバーのパスワード",
        description: "同期サーバーのパスワードまたはトークン。",
        default: "",
        secret: true
    },
    activeProfile: { type: "string", label: "使用中のプロファイル", default: "", hidden: true },
    lastSync: { type: "number", label: "最後の同期", default: 0, hidden: true }
});

// ---- 共通の小さな部品 ----

interface AlertButton { text: string; style?: "cancel" | "destructive" | "default"; onPress?: () => void; }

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

/** 再読み込みを勧める（Windows 版の askReload） */
function askReload(subtitle: string) {
    const reload = () => {
        if (!reloadDiscord()) showToast({ title: "再読み込みできませんでした", body: "Discord を一度終了して、開き直してください。" });
    };
    const shown = showAlert("再読み込みが必要です", subtitle, [
        { text: "あとで", style: "cancel" },
        { text: "今すぐ再読み込み", onPress: reload }
    ]);
    if (!shown) showToast({ title: "再読み込みが必要です", body: subtitle });
}

function Button(props: { label: string; onPress: () => void; disabled?: boolean; kind?: "primary" | "secondary" | "danger"; }) {
    const { View, Text, Pressable } = getReactNative();
    const kind = props.kind ?? "primary";
    const color = kind === "danger" ? COLORS.danger : COLORS.accent;
    return h(Pressable, { onPress: props.disabled ? undefined : props.onPress, disabled: props.disabled, hitSlop: 4, style: { marginTop: 8, marginRight: 8, opacity: props.disabled ? 0.4 : 1 } },
        <View style={{ borderRadius: 9, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: kind === "primary" ? color : "transparent", borderWidth: 1, borderColor: color }}>
            <Text style={{ color: kind === "primary" ? "#ffffff" : color, fontSize: 13, fontWeight: "700" }}>{props.label}</Text>
        </View>);
}

function Input(props: { value: string; onChangeText: (v: string) => void; placeholder?: string; secure?: boolean; maxLength?: number; onEndEditing?: () => void; }) {
    const { TextInput, Text } = getReactNative();
    if (!TextInput) return <Text style={{ color: COLORS.muted, fontSize: 13 }}>文字を入れる部品が見つかりません。</Text>;
    return <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        onEndEditing={props.onEndEditing}
        placeholder={props.placeholder}
        placeholderTextColor={COLORS.muted}
        secureTextEntry={!!props.secure}
        maxLength={props.maxLength}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ color: COLORS.text, fontSize: 14, marginTop: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border }}
    />;
}

// ---- プロファイル ----

/** iOS 版にあるプラグインの名前（Windows 版だけの設定を持ち込まないため）。分からなければ null */
function knownPlugins(): Set<string> | null {
    try {
        const list: readonly PluginDef[] | undefined = plugins;
        return list?.length ? new Set(list.map(p => p.name)) : null;
    } catch {
        return null;
    }
}

function countProfiles(list: Profile[]) {
    profilesState.profiles = list.length;
    return list;
}

/** 今の設定をプロファイルとして保存する（同じ ID なら上書き） */
export function saveProfile(name: string, id = newProfileId()) {
    const profile: Profile = { id, name: name.trim().slice(0, NAME_MAX), savedAt: Date.now(), data: makeSnapshot(getSettings()) };
    saveProfiles(countProfiles(upsertProfile(loadProfiles(), profile)));
    return profile;
}

/** 書き出した文字列を今の設定に重ねる */
function importSnapshot(text: string): ApplyResult {
    let result: ApplyResult = "format";
    updateSettings(s => { result = applySnapshot(s, text, knownPlugins()); });
    return result;
}

/** プロファイルに切り替える。切り替える前の設定は「切り替え前の設定」に残す（Windows 版と同じ） */
export function applyProfile(profile: Profile): ApplyResult {
    if (profile.id !== PREVIOUS_ID) saveProfile(PREVIOUS_NAME, PREVIOUS_ID);
    const result = importSnapshot(profile.data);
    if (result === "ok") settings.store.activeProfile = profile.id;
    return result;
}

function deleteProfile(id: string) {
    saveProfiles(countProfiles(removeProfile(loadProfiles(), id)));
    if (settings.store.activeProfile === id) settings.store.activeProfile = "";
}

function ProfileRow(props: { profile: Profile; active: boolean; onChanged: () => void; }) {
    const React = getReact();
    const { View, Text } = getReactNative();
    const { profile, active } = props;
    const [name, setName] = React.useState(profile.name);
    const isPrevious = profile.id === PREVIOUS_ID;

    const switchTo = () => {
        try {
            if (applyProfile(profile) !== "ok") {
                showToast({ title: "うまくいきませんでした。もう一度試してください。" });
                return;
            }
            askReload(`「${profile.name}」に切り替えました。再読み込みするとすべて反映されます。`);
        } catch (err) {
            log("error", "プロファイル: 切り替えられませんでした", err);
            showToast({ title: "うまくいきませんでした。もう一度試してください。" });
        }
        props.onChanged();
    };
    const overwrite = () => {
        saveProfile(profile.name, profile.id);
        showToast({ title: `「${profile.name}」を今の設定で上書きしました` });
        props.onChanged();
    };
    const remove = () => {
        const run = () => { deleteProfile(profile.id); props.onChanged(); };
        if (!showAlert("プロファイルを削除", `「${profile.name}」を削除します。元に戻せません。`, [
            { text: "キャンセル", style: "cancel" },
            { text: "削除", style: "destructive", onPress: run }
        ])) run();
    };
    const rename = () => {
        const clean = name.trim();
        if (!clean || clean === profile.name) return;
        saveProfiles(renameProfile(loadProfiles(), profile.id, clean));
        props.onChanged();
    };

    return (
        <View style={{ marginTop: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: active ? COLORS.accent : COLORS.border }}>
            {isPrevious
                ? <Text style={{ color: COLORS.text, fontSize: 15 }}>{PREVIOUS_NAME}</Text>
                : <Input value={name} onChangeText={setName} maxLength={NAME_MAX} onEndEditing={rename} />}
            <Text style={{ color: active ? COLORS.accent : COLORS.muted, fontSize: 12, marginTop: 4 }}>
                {active ? "使用中" : `${formatTime(profile.savedAt)} に保存`}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                <Button label="切り替え" onPress={switchTo} />
                {isPrevious ? null : <Button label="上書き保存" kind="secondary" onPress={overwrite} />}
                <Button label="削除" kind="danger" onPress={remove} />
            </View>
        </View>
    );
}

/** プロファイルの一覧と保存（Windows 版の ProfilesPanel） */
function ProfilesPanel() {
    const React = getReact();
    const { View, Text } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    const [name, setName] = React.useState("");
    const profiles = loadProfiles();
    const active = settings.store.activeProfile;

    const create = () => {
        const clean = name.trim();
        if (!clean) return;
        try {
            const profile = saveProfile(clean);
            settings.store.activeProfile = profile.id;
            setName("");
            showToast({ title: `「${profile.name}」を保存しました` });
        } catch (err) {
            log("error", "プロファイル: 保存できませんでした", err);
            showToast({ title: "うまくいきませんでした。もう一度試してください。" });
        }
        rerender();
    };

    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>プロファイル</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>
                今のプラグインと設定をプロファイルとして保存し、ワンタップで切り替えられます。仕事用、ゲーム用、配信用などに分けて使えます。切り替える前の設定は「切り替え前の設定」として自動で残ります。
            </Text>
            {profilesStorage() === "memory" ? <Text style={{ color: COLORS.danger, fontSize: 12, marginTop: 4 }}>保存先が見つからないため、プロファイルはこの起動の間だけ残ります。</Text> : null}
            <Input value={name} onChangeText={setName} maxLength={NAME_MAX} placeholder="プロファイル名（例: ゲーム用）" />
            <View style={{ flexDirection: "row" }}>
                <Button label="今の設定を保存" onPress={create} disabled={!name.trim()} />
            </View>
            {profiles.length
                ? profiles.map(profile => h(ProfileRow, { key: profile.id, profile, active: profile.id === active, onChanged: () => rerender() }))
                : <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 10 }}>まだプロファイルがありません。</Text>}
        </View>
    );
}

// ---- 端末間の同期 ----

type ImportResult = "ok" | "format" | "passphrase";

const IMPORT_MESSAGES: Record<Exclude<ImportResult, "ok">, string> = {
    format: "Nexcord の同期ファイルではありません。",
    passphrase: "パスフレーズが違います。"
};

async function importEncrypted(text: string, passphrase: string): Promise<ImportResult> {
    const result = await decrypt(text.trim(), passphrase);
    if (!result.ok) return result.reason;
    if (importSnapshot(result.plain) !== "ok") return "format";
    settings.store.lastSync = Date.now();
    return "ok";
}

async function encryptCurrent(passphrase: string) {
    return encrypt(makeSnapshot(getSettings()), passphrase);
}

function SyncPanel() {
    const React = getReact();
    const { View, Text } = getReactNative();
    const [passphrase, setPassphrase] = React.useState("");
    const [busy, setBusy] = React.useState<string | null>(null);
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    const ready = passphrase.length >= MIN_PASSPHRASE;
    const random = ensureRandomSource();
    profilesState.random = random;
    const canEncrypt = random !== "なし";
    const { syncUrl, lastSync } = settings.store;

    /** 時間のかかる処理を、ほかのボタンを止めて行う */
    const run = async (label: string, task: () => Promise<void>) => {
        if (busy) return;
        setBusy(label);
        try {
            await task();
        } catch (err) {
            profilesState.lastError = String((err as Error)?.message ?? err);
            log("error", "同期: うまくいきませんでした", err);
            showToast({ title: "うまくいきませんでした。もう一度試してください。" });
        } finally {
            setBusy(null);
            rerender();
        }
    };
    const afterImport = (result: ImportResult) => {
        if (result === "ok") askReload("設定を取り込みました。再読み込みするとすべて反映されます。");
        else showToast({ title: IMPORT_MESSAGES[result] });
    };

    const exportFile = () => run("暗号化しています…", async () => {
        const data = await encryptCurrent(passphrase);
        if (canShareFile()) {
            const result = await shareFile(syncFileName(Date.now()), toBase64(utf8Encode(data)));
            if (result.ok) showToast({ title: "暗号化ファイルを書き出しました" });
            else if (!result.cancelled) showToast({ title: "書き出せませんでした", body: String(result.error || "") });
            return;
        }
        if (copyToClipboard(data)) showToast({ title: "暗号化した文字をクリップボードにコピーしました", body: "ファイルに保存するときは、拡張子を .nxsync にしてください。" });
        else showToast({ title: "書き出せませんでした" });
    });
    const copyText = () => run("暗号化しています…", async () => {
        const data = await encryptCurrent(passphrase);
        if (copyToClipboard(data)) showToast({ title: "暗号化した文字をクリップボードにコピーしました" });
        else showToast({ title: "クリップボードを使えませんでした" });
    });
    const importClipboard = () => run("読み込んでいます…", async () => {
        const text = await readClipboard();
        if (!text?.trim()) {
            showToast({ title: "クリップボードに同期の文字がありません", body: "同期ファイル（.nxsync）の中身をコピーしてから押してください。" });
            return;
        }
        afterImport(await importEncrypted(text, passphrase));
    });
    const uploadNow = () => run("暗号化してアップロードしています…", async () => {
        const { syncUrl: url, syncUser, syncPassword } = settings.store;
        const result = await upload(url, syncUser, syncPassword, await encryptCurrent(passphrase));
        if (!result.success) {
            showToast({ title: syncErrorText(result.status, result.error) });
            return;
        }
        settings.store.lastSync = Date.now();
        showToast({ title: "サーバーにアップロードしました" });
    });
    const downloadNow = () => run("サーバーから取り込んでいます…", async () => {
        const { syncUrl: url, syncUser, syncPassword } = settings.store;
        const result = await download(url, syncUser, syncPassword);
        if (!result.success) {
            showToast({ title: syncErrorText(result.status, result.error) });
            return;
        }
        afterImport(await importEncrypted(result.body, passphrase));
    });

    const off = !!busy || !ready;
    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>端末間の同期（暗号化）</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>
                設定をパスフレーズで暗号化してから書き出します。暗号化はこの端末の中で行うので、ファイルの置き場所やサーバーの管理者にも中身は読めません。パスフレーズは保存されないので、忘れないようにしてください。プロファイルの一覧と同期の設定は同期されません。iPhone では、読み込みは同期ファイルの中身をコピーしてから「クリップボードから読み込む」で行います。
            </Text>
            <Input value={passphrase} onChangeText={setPassphrase} secure placeholder={`パスフレーズ（${MIN_PASSPHRASE} 文字以上）`} />
            {canEncrypt ? null : <Text style={{ color: COLORS.danger, fontSize: 12, marginTop: 4 }}>安全な乱数を使えないため、この iPhone では暗号化（書き出し・アップロード）ができません。読み込みはできます。</Text>}
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                <Button label="暗号化ファイルを書き出す" onPress={exportFile} disabled={off || !canEncrypt} />
                <Button label="暗号化した文字をコピー" kind="secondary" onPress={copyText} disabled={off || !canEncrypt} />
                <Button label="クリップボードから読み込む" kind="secondary" onPress={importClipboard} disabled={off} />
            </View>
            {syncUrl ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    <Button label="サーバーにアップロード" onPress={uploadNow} disabled={off || !canEncrypt} />
                    <Button label="サーバーから取り込む" kind="secondary" onPress={downloadNow} disabled={off} />
                </View>
            ) : null}
            {busy ? <Text style={{ color: COLORS.accent, fontSize: 12, marginTop: 6 }}>{busy}（鍵を作るのに少し時間がかかります）</Text> : null}
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 6 }}>
                {lastSync ? `最後の同期: ${formatTime(lastSync)}` : "まだ同期していません。"}
            </Text>
        </View>
    );
}

export default definePlugin({
    name: SELF,
    description: "プラグインと設定をプロファイルとして保存して切り替えます。エンドツーエンド暗号化で端末間の同期もできます。",
    note: "Windows 版と同じ暗号化の形なので、Windows 版と iOS 版で設定を行き来できます。iOS 版にはクイック CSS がないので含めません（Windows 版の CSS は変わりません）。Windows 版だけにあるプラグインの設定は取り込みません。暗号化ファイルは共有シートで書き出し、読み込みはクリップボードから行います。プロファイルの一覧はこの iPhone の中にだけ保存します",
    enabledByDefault: true,
    settings,
    start() {
        try {
            profilesState.profiles = loadProfiles().length;
            profilesState.storage = profilesStorage();
            profilesState.random = ensureRandomSource();
            profilesState.status = "動いている";
        } catch (err) {
            profilesState.status = "読み込めず";
            profilesState.lastError = String((err as Error)?.message ?? err);
            log("warn", "プロファイル: 一覧を読めませんでした", err);
        }
    },
    stop() {
        profilesState.status = "止まっている";
    }
});

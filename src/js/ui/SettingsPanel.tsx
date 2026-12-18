/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の設定画面。Windows 版の Nexcord の設定（上に入口・ストアの棚・下に困ったときの道具）を、
// iOS の設定アプリのような落ち着いた並びにしたもの。色は選んだテーマ（panelColors）に合わせる。
//
// ページの並び：
//   ホーム   … 検索 / よく使うもの（カスタマイズ・ストア・Mirei AI）/ オンのプラグイン / オフのプラグイン /
//              全般 / 困ったとき / 情報 / Axiethic と NEX のロゴ・著作権表記（BrandFooter）
//   カスタマイズ … プレビュー / テーマ・背景・フォント・アイコンのタブ（Windows 版のカスタマイズと同じ）
//   ストア   … 検索 / Windows 版と同じ棚
//   プラグイン … オンオフ / 使う / 設定 / iOS 版での違い
// Discord の設定の一覧に出す Nexcord の項目（settingsEntry.tsx）も、この分け方と名前にそろえてある。

import { isRunning, startPlugin, stopPlugin, type PluginDef } from "../api/plugins";
import type { OptionDef } from "../api/options";
import { getSettings, onSettingsChange, settingsStorage, updateSettings } from "../api/settings";
import { recentLogs } from "../logger";
import { countInitialized, getRegistry } from "../metro";
import { copyToClipboard } from "../native/modules";
import { plugins } from "../plugins";
import { getReact, getReactNative, h } from "./react";
import { COMMIT_BAR_HEIGHT, CommitBar, CustomizeSection, reloadDiscord, RELOAD_FAILED } from "./ThemeSection";
import type { CustomizeTab } from "./customizeModel";
import { sendTweakCommand, tweakSupports } from "../native/commands";
import { PluginOptionList } from "./PluginOptions";
import { panelColors, themeSettings } from "../theme";
import { PRESETS, type PresetName } from "../theme/colors";
import { themeName } from "./customizeModel";
import { imageActive } from "../theme/extras";
import { COLORS, tones } from "./panelColors";
import { buildShelves } from "./storeShelves";
import { BrandFooter, brandLogoUri } from "./BrandFooter";
import { Cell, DisclosureCell, FadeIn, Glyph, type GlyphName, GlyphTile, Group, NexSwitch, PageHeader, PluginTile, SearchField, Separated, SwitchCell } from "./controls";
import { compareTitles, pluginTitle } from "./pluginNames";

declare const NEXCORD_VERSION: string;

const REPO_URL = "https://github.com/yua06nex-ofc/Nexcord-Mobile";

export { COLORS };

/** 画面のほかの場所（診断など）から呼べる操作。index.ts が入れる */
export const panelActions: { showDiagnostics?: () => void; collectReport?: () => string; } = {};

/** ページの名前。プラグインのページはプラグインの名前 */
export const HOME_PAGE = "";
export const STORE_PAGE = "__store";
export const THEME_PAGE = "__theme";
export const MIREI_PLUGIN = "MireiAI";

function useSettingsVersion() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onSettingsChange(() => rerender()), []);
}

function isEnabled(plugin: PluginDef) {
    return getSettings().plugins[plugin.name]?.enabled ?? !!plugin.enabledByDefault;
}

function setEnabled(plugin: PluginDef, value: boolean) {
    updateSettings(s => { s.plugins[plugin.name] = { ...s.plugins[plugin.name], enabled: value }; });
    if (value) startPlugin(plugin);
    else stopPlugin(plugin);
}

/** 日本語の名前で並べる */
function byName(a: PluginDef, b: PluginDef) {
    return compareTitles(a.name, b.name);
}

/** 一覧に出す、いまのテーマのあらまし */
function themeSummary() {
    const t = themeSettings();
    const mode = imageActive(t) ? "写真" : t.gradient ? "グラデーション" : "単色";
    return [themeName(t.preset), mode, t.font ? "フォント" : ""].filter(Boolean).join(" / ");
}

/** いまのテーマの地の色とアクセントの色 */
function themeDotColors(): [string, string] {
    const t = themeSettings();
    if (t.preset === "custom") return [t.customBase, t.customAccent];
    if (t.preset === "discord") return ["#313338", "#5865f2"];
    const preset = PRESETS[t.preset as PresetName];
    return preset ? [preset.base, preset.accent] : [COLORS.base, COLORS.accent];
}

/** 入口の「カスタマイズ」の頭：いまのテーマの地の色の上に、キットのテーマの絵 */
function ThemeTile() {
    const { View } = getReactNative();
    const [base, accent] = themeDotColors();
    return (
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: base, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: COLORS.border }}>
            <Glyph name="theme" size={20} color={accent} active />
        </View>
    );
}

/**
 * ホームのいちばん上：Nexcord のロゴ・版・いまの状態（テーマ・オンのプラグインの数・tweak）。
 * ロゴの画像が読めないとき（オフラインなど）は、テーマの色の四角に N の字
 */
function HomeHero(props: { onCount: number; tweak?: string; }) {
    const React = getReact();
    const { View, Text, Image } = getReactNative();
    const [failed, setFailed] = React.useState(false);
    const [base, accent] = themeDotColors();
    const t = tones();
    const chip = (label: string, value: string, color?: string) => (
        <View key={label} style={{ flexDirection: "row", alignItems: "center", height: 24, paddingHorizontal: 9, borderRadius: 12, backgroundColor: t.field, marginRight: 6, marginTop: 6 }}>
            {color ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color, marginRight: 6 }} /> : null}
            <Text style={{ color: COLORS.muted, fontSize: 11.5 }}>{label}</Text>
            <Text style={{ color: COLORS.text, fontSize: 11.5, fontWeight: "700", marginLeft: 4 }}>{value}</Text>
        </View>
    );
    return (
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 18, paddingHorizontal: 2 }}>
            {Image && !failed
                ? h(Image, { source: { uri: brandLogoUri("nexcord-logo.png") }, onError: () => setFailed(true), style: { width: 56, height: 56, borderRadius: 15, backgroundColor: base }, accessibilityLabel: "Nexcord のロゴ" })
                : (
                    <View style={{ width: 56, height: 56, borderRadius: 15, backgroundColor: base, borderWidth: 1, borderColor: COLORS.border, alignItems: "center", justifyContent: "center" }}>
                        <Text style={{ color: accent, fontSize: 26, fontWeight: "900" }}>N</Text>
                    </View>
                )}
            <View style={{ flex: 1, marginLeft: 14 }}>
                <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                    <Text style={{ color: COLORS.text, fontSize: 26, fontWeight: "800", letterSpacing: -0.9 }}>Nexcord</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 13, fontWeight: "600", marginLeft: 8 }}>{`v${NEXCORD_VERSION}`}</Text>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: -2 }}>
                    {chip("テーマ", themeName(themeSettings().preset), accent)}
                    {chip("オン", `${props.onCount}`)}
                    {chip("tweak", props.tweak ?? "なし")}
                </View>
            </View>
        </View>
    );
}

/** 検索の言葉から、カスタマイズのどのタブを開くか */
function searchTab(query: string): CustomizeTab | undefined {
    if (matchesQuery(query, "フォント 文字 font")) return "type";
    if (matchesQuery(query, "アイコン icon")) return "icon";
    if (matchesQuery(query, "背景 写真 画像 グラデーション")) return "background";
    return undefined;
}

function pageTitle(page: string) {
    if (page === HOME_PAGE) return "Nexcord";
    if (page === STORE_PAGE) return "ストア";
    if (page === THEME_PAGE) return "カスタマイズ";
    return pluginTitle(page);
}

/** 「Mirei AI」と「MireiAI」のように、空白と大文字小文字だけの違いなら同じ名前とみる */
function sameName(a: string, b: string) {
    return a.replace(/\s+/g, "").toLowerCase() === b.replace(/\s+/g, "").toLowerCase();
}

function hasVisibleOptions(plugin: PluginDef) {
    const defs = plugin.settings?.defs as Record<string, OptionDef> | undefined;
    return !!defs && Object.values(defs).some(def => !def.hidden);
}

// ---- 行 ----

/** プラグインの 1 行。スイッチは右、行を押すとそのプラグインのページへ */
function PluginRow(props: { plugin: PluginDef; onOpen: () => void; }) {
    const { plugin } = props;
    const enabled = isEnabled(plugin);
    const broken = enabled && !isRunning(plugin.name);
    return (
        <Cell
            title={pluginTitle(plugin.name)}
            icon={<PluginTile name={plugin.name} />}
            badge={plugin.highRisk ? "注意" : undefined}
            subtitle={broken ? "動いていません（ログを確認してください）" : plugin.description}
            warn={broken}
            onPress={props.onOpen}
            right={<NexSwitch value={enabled} onChange={v => setEnabled(plugin, v)} />}
        />
    );
}

function LogView() {
    const { Text, View } = getReactNative();
    const lines = recentLogs().slice(-60);
    return (
        <View style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
            <Text selectable style={{ color: COLORS.muted, fontSize: 11, lineHeight: 15, fontFamily: "Menlo" }}>
                {lines.length ? lines.join("\n") : "ログはありません"}
            </Text>
        </View>
    );
}

// ---- ページ ----

/** ページの中身を縦に並べる入れ物 */
function Stack(props: { children?: unknown; }) {
    return h(getReactNative().View, null, props.children);
}

interface Nav {
    open: (page: string) => void;
    back: () => void;
    backLabel: string;
}

/** プラグインごとのページ：オンオフ・使う画面・設定・iOS 版での違い */
function PluginPage(props: { plugin: PluginDef; nav: Nav; }) {
    const { Text } = getReactNative();
    const { plugin } = props;
    const enabled = isEnabled(plugin);
    const broken = enabled && !isRunning(plugin.name);
    return (
        <Stack>
            <PageHeader back={{ label: props.nav.backLabel, onPress: props.nav.back }} title={pageTitle(plugin.name)} subtitle={plugin.description} />
            {sameName(pluginTitle(plugin.name), plugin.name) ? null : <Text style={{ color: tones().faint, fontSize: 12, marginHorizontal: 2, marginTop: -12, marginBottom: 18 }}>{`Windows 版の名前：${plugin.name}`}</Text>}
            <Group footer={plugin.highRisk ? "Discord の規約上リスクの高い機能です。自分の責任で使ってください。" : undefined}>
                <SwitchCell title="このプラグインを使う" subtitle={broken ? "動いていません（ログを確認してください）" : undefined} warn checked={enabled} onChange={v => setEnabled(plugin, v)} />
            </Group>
            {plugin.Page && enabled ? <Group title="使う">{h(plugin.Page, null)}</Group> : null}
            {hasVisibleOptions(plugin) ? <Group title="設定"><PluginOptionList plugin={plugin} c={COLORS} /></Group> : null}
            {plugin.note ? (
                <Group title="iOS 版での違い">
                    <Text style={{ color: COLORS.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingVertical: 12 }}>{plugin.note}</Text>
                </Group>
            ) : null}
        </Stack>
    );
}

/** Nexcord ストア（Windows 版のストアのタブと同じ棚の並び） */
function StorePage(props: { nav: Nav; query: string; setQuery: (q: string) => void; }) {
    const { Text } = getReactNative();
    const shelves = buildShelves(plugins, props.query);
    const total = new Set(buildShelves(plugins).flatMap(s => s.items.map(i => i.name))).size;
    return (
        <Stack>
            <PageHeader
                back={{ label: props.nav.backLabel, onPress: props.nav.back }}
                title="ストア"
                subtitle={`Nexcord チームがコードを確認したプラグインを、ジャンル別に並べています。iOS 版で使えるもの ${plugins.length} 個。`}
            />
            <SearchField value={props.query} onChange={props.setQuery} placeholder="ストアを検索" />
            {shelves.map(shelf => h(Group, { key: shelf.id, title: shelf.title, footer: shelf.note, inset: 60 },
                ...shelf.items.map(item => {
                    if (item.kind === "plugin") return h(PluginRow, { key: item.name, plugin: item.plugin, onOpen: () => props.nav.open(item.name) });
                    if (item.kind === "builtIn") return h(Cell, { key: item.name, title: pluginTitle(item.name), icon: h(PluginTile, { name: item.name }), subtitle: item.detail, chevron: true, onPress: () => props.nav.open(item.name === "NexcordTheme" ? THEME_PAGE : item.name) });
                    return h(Cell, { key: item.name, title: pluginTitle(item.name), icon: h(PluginTile, { name: item.name }), subtitle: item.name, value: "準備中", dim: true });
                })))}
            {shelves.length ? null : <Text style={{ color: COLORS.muted, fontSize: 14, marginHorizontal: 16, marginBottom: 24 }}>「{props.query}」に合うものはありません（全部で {total} 個）</Text>}
            <Text style={{ color: tones().faint, fontSize: 12, lineHeight: 17, marginHorizontal: 16 }}>
                「準備中」は Windows 版から順に移植しています。ストアに並ぶのは Nexcord に同梱され、コードが確認されたプラグインだけです。外部から読み込んだコードを実行することはありません。
            </Text>
        </Stack>
    );
}

function ThemePage(props: { nav: Nav; initialTab?: CustomizeTab; onNotice: (text: string) => void; }) {
    return (
        <Stack>
            <PageHeader back={{ label: props.nav.backLabel, onPress: props.nav.back }} title="カスタマイズ" subtitle="チャットの見た目とアプリのアイコンを選べます。選んだものはプレビューで確かめてから保存します。" />
            <CustomizeSection onNotice={props.onNotice} initialTab={props.initialTab} />
        </Stack>
    );
}

/** 検索とホームで同じ行を出すための、設定の項目の一覧 */
interface SettingItem { id: string; words: string; row: () => unknown; /** 検索の結果に出すときだけ違う行にする */ searchRow?: () => unknown; }

/** 平仮名を片仮名にそろえ、小文字にする（検索の比べ方） */
export function normalizeQuery(text: string) {
    return text.toLowerCase().replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60)).replace(/\s+/g, " ").trim();
}

export function matchesQuery(query: string, ...texts: (string | undefined)[]) {
    const q = normalizeQuery(query);
    if (!q) return true;
    const hay = normalizeQuery(texts.filter(Boolean).join(" "));
    return q.split(" ").every(part => hay.includes(part));
}

function HomePage(props: {
    nav: Nav; embedded?: boolean; query: string; setQuery: (q: string) => void;
    openTheme: (tab?: CustomizeTab) => void; openStore: (query: string) => void; onNotice: (text: string) => void; onClose?: () => void;
}) {
    const React = getReact();
    const { Text, Linking, View } = getReactNative();
    const { nav } = props;
    const settings = getSettings();
    const native = (globalThis as { __NEXCORD_NATIVE__?: Record<string, unknown>; }).__NEXCORD_NATIVE__;
    const registry = getRegistry();
    const [showLogs, setShowLogs] = React.useState(false);
    const [showState, setShowState] = React.useState(false);
    const [showOff, setShowOff] = React.useState(false);
    // オンとオフの分け方は、ページを開いたときのまま（スイッチを押した行が目の前から消えないように）
    const [onAtOpen] = React.useState(() => new Set(plugins.filter(isEnabled).map(p => p.name)));

    const sorted = [...plugins].sort(byName);
    const onList = sorted.filter(p => onAtOpen.has(p.name));
    const offList = sorted.filter(p => !onAtOpen.has(p.name));
    const mirei = plugins.find(p => p.name === MIREI_PLUGIN);
    const pages = plugins.filter(p => p.Page && p !== mirei && isEnabled(p)).sort(byName);

    const showDiagnostics = () => {
        if (!props.onClose) return panelActions.showDiagnostics?.();
        props.onClose();
        // 画面が閉じきる前にアラートを出すと iOS が表示を断るので、少し待つ
        const timer = (globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown; }).setTimeout;
        if (timer) timer(() => panelActions.showDiagnostics?.(), 700);
        else panelActions.showDiagnostics?.();
    };
    const copyReport = () => {
        const report = panelActions.collectReport?.() ?? "";
        props.onNotice(copyToClipboard(report) ? `診断をコピーしました（${report.length} 文字）` : "コピーできませんでした");
    };
    const reload = () => { if (!reloadDiscord()) props.onNotice(RELOAD_FAILED); };
    const icon = (name: GlyphName) => <Glyph name={name} size={21} color={COLORS.accent} />;

    // ---- 設定の項目（ホームと検索で同じものを出す） ----
    const general: SettingItem[] = [
        {
            id: "startup", words: "起動 アニメーション スプラッシュ",
            row: () => <SwitchCell key="startup" title="起動アニメーションを表示" subtitle="次の起動から反映されます" checked={settings.startupAnimation} onChange={v => updateSettings(s => { s.startupAnimation = v; })} />
        },
        {
            id: "entry", words: "Discord 設定 一覧 入口 表示",
            row: () => <SwitchCell key="entry" title="Discord の設定に Nexcord を表示" subtitle="設定の画面がおかしいときはオフに" checked={settings.settingsEntry} onChange={v => updateSettings(s => { s.settingsEntry = v; })} />
        },
        {
            id: "diagOnUpdate", words: "更新 診断 アップデート",
            row: () => <SwitchCell key="diagOnUpdate" title="更新後に診断を表示" subtitle="新しい版で最初に起動したとき" checked={settings.showDiagnosticsOnUpdate} onChange={v => updateSettings(s => { s.showDiagnosticsOnUpdate = v; })} />
        }
    ];
    const help: SettingItem[] = [
        { id: "reload", words: "再読み込み 再起動 リロード 反映 reload", row: () => <Cell key="reload" title="Discord を再読み込み" subtitle="「次の起動から反映」の設定をすぐ反映します" icon={icon("reload")} onPress={reload} /> },
        { id: "diag", words: "診断 状態 diagnostics", row: () => <Cell key="diag" title="診断を表示" icon={icon("pulse")} onPress={showDiagnostics} /> },
        { id: "copy", words: "診断 コピー 報告 report", row: () => <Cell key="copy" title="診断の詳細をコピー" icon={icon("copy")} onPress={copyReport} /> },
        ...tweakSupports("menu") ? [{ id: "menu", words: "復旧 メニュー recovery セーフ", row: () => <Cell key="menu" title="復旧メニューを開く" subtitle="振る・3 本指の長押しでも開けます" icon={icon("lifebuoy")} onPress={() => sendTweakCommand("menu")} /> }] : [],
        {
            id: "logs", words: "ログ log 記録",
            row: () => <DisclosureCell key="logs" title="ログ" subtitle="最近の 60 行" icon={icon("doc")} open={showLogs} onToggle={() => setShowLogs(!showLogs)} />,
            searchRow: () => <Cell key="logs" title="ログを見る" icon={icon("doc")} chevron onPress={() => { setShowLogs(true); props.setQuery(""); }} />
        }
    ];
    const source = () => <Cell key="source" title="ソースコード" subtitle="GPL-3.0-or-later" value="GitHub" icon={icon("code")} onPress={() => Linking?.openURL?.(REPO_URL)} />;

    const entrances = (
        <Group inset={62}>
            <Cell tall title="カスタマイズ" subtitle={themeSummary()} icon={<ThemeTile />} chevron onPress={() => props.openTheme()} />
            <Cell tall title="ストア" subtitle={`${plugins.length} 個のプラグインをジャンル別に`} icon={<GlyphTile name="store" />} chevron onPress={() => props.openStore("")} />
            {mirei ? <Cell tall title="Mirei AI" subtitle={isEnabled(mirei) ? "開く" : "オフ（押すとオンにできます）"} icon={<GlyphTile name="mirei" />} chevron onPress={() => nav.open(mirei.name)} /> : null}
            {pages.map(p => <Cell key={p.name} tall title={pluginTitle(p.name)} subtitle={p.name === "NexcordNavigator" ? "サーバー・チャンネル・DM・フォルダ" : "開く"} icon={<GlyphTile name={p.name === "NexcordNavigator" ? "list" : "open"} />} chevron onPress={() => nav.open(p.name)} />)}
        </Group>
    );

    const header = <HomeHero onCount={plugins.filter(isEnabled).length} tweak={native?.tweakVersion ? String(native.tweakVersion) : undefined} />;
    const search = <SearchField value={props.query} onChange={props.setQuery} placeholder="プラグインや設定を探す" />;

    // ---- 検索の結果 ----
    if (props.query.trim()) {
        const q = props.query;
        const pluginHits = sorted.filter(p => matchesQuery(q, p.name, pluginTitle(p.name), p.description));
        const optionHits = sorted.flatMap(p => {
            if (pluginHits.includes(p)) return [];
            const defs = (p.settings?.defs ?? {}) as Record<string, OptionDef & { label?: string; description?: string; }>;
            return Object.entries(defs)
                .filter(([key, def]) => !def.hidden && matchesQuery(q, def.label ?? key, def.description))
                .map(([key, def]) => <Cell key={`${p.name}.${key}`} title={def.label ?? key} subtitle={pluginTitle(p.name)} icon={<PluginTile name={p.name} size={28} />} chevron onPress={() => nav.open(p.name)} />);
        });
        const pageHits = [
            matchesQuery(q, "カスタマイズ テーマ 色 カラー グラデーション 背景 写真 画像 フォント 文字 アイコン 共有コード theme")
                ? <Cell key="theme" title="カスタマイズ" subtitle={themeSummary()} icon={<ThemeTile />} chevron onPress={() => props.openTheme(searchTab(q))} /> : null,
            matchesQuery(q, "ストア プラグイン 追加 store") ? <Cell key="store" title="ストア" icon={<GlyphTile name="store" />} chevron onPress={() => props.openStore("")} /> : null
        ];
        const settingHits = [...general, ...help].filter(item => matchesQuery(q, item.words)).map(item => (item.searchRow ?? item.row)());
        if (matchesQuery(q, "ソースコード github ライセンス source")) settingHits.push(source());
        const nothing = !pluginHits.length && !optionHits.length && !pageHits.some(Boolean) && !settingHits.length;
        return (
            <Stack>
                {header}
                {search}
                {pluginHits.length ? <Group title="プラグイン" inset={60}>{pluginHits.map(p => h(PluginRow, { key: p.name, plugin: p, onOpen: () => nav.open(p.name) }))}</Group> : null}
                <Group inset={62}>{pageHits}</Group>
                {optionHits.length ? <Group title="プラグインの設定" inset={56}>{optionHits}</Group> : null}
                {settingHits.length ? <Group title="Nexcord の設定">{settingHits}</Group> : null}
                {nothing ? <Text style={{ color: COLORS.muted, fontSize: 14, marginHorizontal: 16, marginBottom: 16 }}>「{q}」に合うものは見つかりませんでした。</Text> : null}
                <Group>
                    <Cell title={`ストアで「${q.trim()}」を探す`} tone="accent" onPress={() => props.openStore(q.trim())} />
                </Group>
            </Stack>
        );
    }

    // ---- ホーム ----
    const offRows = offList.map(p => h(PluginRow, { key: p.name, plugin: p, onOpen: () => nav.open(p.name) }));
    const foldOff = offList.length > 6;
    return (
        <Stack>
            {header}
            {search}
            {entrances}

            {plugins.length ? (
                <Stack>
                    <Group title="オンのプラグイン" aside={`${onList.length}`} inset={60}>
                        {onList.length
                            ? onList.map(p => h(PluginRow, { key: p.name, plugin: p, onOpen: () => nav.open(p.name) }))
                            : <Cell title="まだありません" subtitle="ストアや下の一覧から追加できます" dim />}
                    </Group>
                    {offList.length ? (
                        foldOff ? (
                            <Group title="オフのプラグイン" aside={`${offList.length}`}>
                                <DisclosureCell title={showOff ? "たたむ" : "すべて表示"} subtitle={offList.slice(0, 3).map(p => pluginTitle(p.name)).join("・") + (offList.length > 3 ? " など" : "")} open={showOff} onToggle={() => setShowOff(!showOff)} />
                                {showOff ? <FadeIn from="below" duration={180}><Separated inset={60}>{offRows}</Separated></FadeIn> : null}
                            </Group>
                        ) : <Group title="オフのプラグイン" aside={`${offList.length}`} inset={60}>{offRows}</Group>
                    ) : null}
                </Stack>
            ) : (
                <Group title="プラグイン">
                    <Cell title="まだありません" subtitle="Windows 版のプラグインを順に移植しています。" dim />
                </Group>
            )}

            <Group title="全般" footer="「視差効果を減らす」がオンのときは、起動アニメーションは出ません。">
                {general.map(item => item.row())}
            </Group>

            <Group title="困ったとき" inset={52} footer="iPhone を振るか、3 本の指で画面を長押しすると、いつでも復旧メニューを開けます。">
                {help.map(item => item.row())}
                {showLogs ? <FadeIn from="below" duration={180}><LogView /></FadeIn> : null}
            </Group>

            <Group title="情報" inset={52} footer="この画面は、Discord の「設定」と復旧メニューのどちらからでも開けます。">
                <Cell title="Nexcord" value={NEXCORD_VERSION} icon={icon("info")} />
                <Cell title="NexcordTweak" value={String(native?.tweakVersion ?? "なし")} icon={<View style={{ width: 21 }} />} />
                <DisclosureCell title="くわしい状態" subtitle="読み込み方式・モジュール・保存先" icon={<View style={{ width: 21 }} />} open={showState} onToggle={() => setShowState(!showState)} />
                {showState ? (
                    <FadeIn from="below" duration={180}>
                        <Separated inset={52}>
                            <Cell title="読み込み方式" value={String(native?.loadPath ?? "-")} icon={<View style={{ width: 21 }} />} />
                            <Cell title="nexcord.js の取得元" value={String(native?.bundleSource ?? "-")} icon={<View style={{ width: 21 }} />} />
                            <Cell title="Discord のモジュール" value={registry ? `${registry.size} 個（初期化済み ${countInitialized()}）` : "見つからない"} icon={<View style={{ width: 21 }} />} />
                            <Cell title="設定の保存先" value={settingsStorage() === "SettingsManager" ? "iPhone 本体" : "保存されません"} icon={<View style={{ width: 21 }} />} />
                        </Separated>
                    </FadeIn>
                ) : null}
                {source()}
            </Group>

            <BrandFooter />
        </Stack>
    );
}

/**
 * embedded：Discord の設定の中に入れて出す（閉じるボタンは Discord の戻るボタンに任せる）。
 * そうでなければ全画面のパネル（復旧メニューから開くとき）。
 * initialPage：最初に開くページ（Discord の設定の「テーマ」「ストア」から来たとき）。
 */
export function SettingsPanel(props: { onClose?: () => void; embedded?: boolean; initialPage?: string; }) {
    const React = getReact();
    const { View, Text, ScrollView, Pressable } = getReactNative();
    useSettingsVersion();
    Object.assign(COLORS, panelColors());

    const [nav, setNav] = React.useState<{ page: string; stack: string[]; dir: "left" | "right" | "none"; }>({ page: props.initialPage ?? HOME_PAGE, stack: [], dir: "none" });
    const [query, setQuery] = React.useState("");
    const [storeQuery, setStoreQuery] = React.useState("");
    const [themeTab, setThemeTab] = React.useState<CustomizeTab | undefined>(undefined);
    const [notice, setNotice] = React.useState("");

    // お知らせは少したったら消す
    React.useEffect(() => {
        if (!notice) return;
        const g = globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown; clearTimeout?: (id: unknown) => void; };
        const id = g.setTimeout?.(() => setNotice(""), 5000);
        return () => { g.clearTimeout?.(id); };
    }, [notice]);

    const open = (page: string) => setNav(n => ({ page, stack: [...n.stack, n.page], dir: "right" }));
    const back = () => setNav(n => ({ page: n.stack[n.stack.length - 1] ?? HOME_PAGE, stack: n.stack.slice(0, -1), dir: "left" }));
    const navApi: Nav = { open, back, backLabel: pageTitle(nav.stack[nav.stack.length - 1] ?? HOME_PAGE) };

    const onTheme = nav.page === THEME_PAGE;
    const plugin = plugins.find(p => p.name === nav.page);
    let content: unknown;
    if (nav.page === STORE_PAGE) content = <StorePage nav={navApi} query={storeQuery} setQuery={setStoreQuery} />;
    else if (nav.page === THEME_PAGE) content = <ThemePage nav={navApi} initialTab={themeTab} onNotice={setNotice} />;
    else if (plugin) content = <PluginPage plugin={plugin} nav={navApi} />;
    else content = (
        <HomePage
            nav={navApi}
            embedded={props.embedded}
            query={query}
            setQuery={setQuery}
            openTheme={tab => { setThemeTab(tab); open(THEME_PAGE); }}
            openStore={q => { setStoreQuery(q); open(STORE_PAGE); }}
            onNotice={setNotice}
            onClose={props.onClose}
        />
    );

    return (
        <View style={{ flex: 1, backgroundColor: COLORS.base }}>
            {props.onClose && !props.embedded ? (
                <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 4 }}>
                    {h(Pressable, { onPress: props.onClose, hitSlop: 12, style: ({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.5 : 1 }) },
                        <Text style={{ color: COLORS.accent, fontSize: 17, fontWeight: "600" }}>閉じる</Text>)}
                </View>
            ) : null}

            <ScrollView key={nav.page || "home"} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: props.embedded ? 12 : 4, paddingBottom: onTheme ? COMMIT_BAR_HEIGHT + 32 : 56 }}>
                {h(FadeIn, { key: nav.page || "home", from: nav.dir === "none" ? "none" : nav.dir === "right" ? "right" : "left" }, content)}
            </ScrollView>

            {onTheme ? <CommitBar onNotice={setNotice} /> : null}

            {notice ? (
                <View pointerEvents="none" style={{ position: "absolute", left: 16, right: 16, bottom: onTheme ? COMMIT_BAR_HEIGHT + 12 : 28 }}>
                    {h(FadeIn, { key: notice, from: "below", style: { backgroundColor: COLORS.card, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 0.5, borderColor: tones().separator, shadowColor: "#000000", shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } } },
                        <Text style={{ color: COLORS.text, fontSize: 14, lineHeight: 20 }}>{notice}</Text>)}
                </View>
            ) : null}
        </View>
    );
}

// h を JSX が使う（tsconfig の jsxFactory）
void h;

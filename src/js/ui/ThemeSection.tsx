/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 設定画面の「カスタマイズ」。Nexcord-Settings-Kit の見本と同じ並び：
//   タブ（テーマ・背景・フォント・アイコン）→ プレビュー → 選ぶ板 → 下に固定の帯（もどす・保存）。
// 選んだものはまず下書き（customizeDraft）に置いてプレビューだけを変え、「保存」で設定に書いて Discord を再読み込みする
// （Discord の画面は色を描くときに一度だけ読むため）。色の選び方は Windows 版の NexcordTheme と同じ。

import { onSettingsChange } from "../api/settings";
import { APP_ICONS, canSetAppIcon, iconPreviewUri } from "../native/appIcon";
import { sendTweakCommand } from "../native/commands";
import { getNativeModule } from "../native/modules";
import { THEME_DEFAULTS, type ThemeSettings } from "../theme";
import { imageUri } from "../native/media";
import { CHAT_STYLES, type ChatStyle, GRADIENT_PRESETS, type GradientPresetName, isHexColor, mix, PRESETS, type PresetName } from "../theme/colors";
import { IOS_FONTS, OVERLAY_RANGE } from "../theme/extras";
import { gradientColorsFor } from "../theme/gradient";
import { CheckMark, Details, GhostButton, Slider, Subtle } from "./controls";
import { draftIcon, draftMode, draftStatus, draftTheme, discardDraft, hasDraft, isSaving, onDraftChange, pickDraft, pickIcon, pickMode, saveDraft } from "./customizeDraft";
import { ChatSample, CustomizePreview } from "./CustomizePreview";
import { BACKGROUND_MODES, CHAT_STYLE_LABELS, CUSTOMIZE_TABS, type CustomizeTab, GRADIENT_LABELS, MODE_LABELS, MODE_SHORT, TAB_LABELS, THEME_LABELS, themeColors, themeName, usesPhoto, visibleKeys, type BackgroundMode } from "./customizeModel";
import { GradientFill, Icon, type IconName } from "./icons";
import { COLORS, withAlpha } from "./panelColors";
import { getReact, getReactNative, h } from "./react";
import { BackgroundPhotos, FontGroup, NotYetOnIOS, ShareCodeGroup } from "./ThemeExtras";

/**
 * Discord を再読み込みする。できなければ false。
 * 公開版の Discord では JS からは再読み込みできないので、tweak（0.0.14 から）に頼む。
 * 古い tweak では、Discord のネイティブの仕組みを順に試す。
 */
export function reloadDiscord() {
    if (sendTweakCommand("reload")) return true;
    for (const [name, method] of [["BundleUpdaterManager", "reload"], ["DevSettings", "reload"]] as const) {
        const mod = getNativeModule(name)?.module as Record<string, unknown> | undefined;
        const fn = mod?.[method];
        if (typeof fn !== "function") continue;
        try {
            fn.call(mod, "Nexcord の設定を反映");
            return true;
        } catch { }
    }
    return false;
}

export const RELOAD_FAILED = "再読み込みできませんでした。tweak が古い（0.0.14 より前）ためです。iPhone を振って復旧メニューの「再起動」を押してください。";

/** 下書きと設定が変わったら描き直す */
function useDraftVersion() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        const offDraft = onDraftChange(() => rerender());
        const offSettings = onSettingsChange(() => rerender());
        return () => { offDraft(); offSettings(); };
    }, []);
}

// ---- 選ぶ札（キットの choice） ----

/** 2 列に並べる札。上に絵、下に名前と選んでいる印 */
function ChoiceCard(props: { key?: string; label: string; selected: boolean; onPress: () => void; children?: unknown; }) {
    const { View, Text, Pressable } = getReactNative();
    return h(Pressable, { onPress: props.onPress, accessibilityRole: "button", accessibilityLabel: props.label, accessibilityState: { selected: props.selected }, style: ({ pressed }: { pressed: boolean; }) => ({ width: "48.5%", marginBottom: 10, opacity: pressed ? 0.75 : 1 }) },
        <View style={{ borderRadius: 11, borderWidth: props.selected ? 2 : 1, borderColor: props.selected ? COLORS.sel : withAlpha(COLORS.text, 0.14), backgroundColor: COLORS.tile, padding: props.selected ? 4 : 5 }}>
            {props.children}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 5, paddingTop: 7, paddingBottom: 3, minHeight: 31 }}>
                <Text numberOfLines={1} style={{ flex: 1, color: COLORS.text, fontSize: 13, fontWeight: "700" }}>{props.label}</Text>
                {props.selected ? <CheckMark size={17} /> : null}
            </View>
        </View>);
}

function CardGrid(props: { children?: unknown; }) {
    const { View } = getReactNative();
    return <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>{props.children}</View>;
}

/** テーマの札の絵：左に一覧の列、右にメッセージの線 */
function ThemeSample(props: { base: string; accent: string; }) {
    const { View } = getReactNative();
    const bar = (width: string, opacity: number) => <View style={{ width, height: 3, borderRadius: 2, backgroundColor: props.accent, opacity, marginBottom: 5 }} />;
    const message = (avatar: unknown, second: string) => (
        <View style={{ flexDirection: "row", alignItems: "center", marginVertical: 3 }}>
            {avatar}
            <View style={{ flex: 1, marginLeft: 6 }}>
                <View style={{ width: "38%", height: 2.5, borderRadius: 2, backgroundColor: "#f1edf1", opacity: 0.85, marginBottom: 3 }} />
                <View style={{ width: second, height: 2.5, borderRadius: 2, backgroundColor: "#f1edf1", opacity: 0.36 }} />
            </View>
        </View>
    );
    return (
        <View style={{ height: 60, flexDirection: "row", borderRadius: 6, overflow: "hidden", backgroundColor: props.base }}>
            <View style={{ width: "22%", backgroundColor: "rgba(0, 0, 0, 0.17)", paddingVertical: 10, paddingHorizontal: 5, borderRightWidth: 1, borderRightColor: "rgba(255, 255, 255, 0.05)" }}>
                {bar("66%", 0.62)}{bar("90%", 0.27)}{bar("52%", 0.25)}
            </View>
            <View style={{ flex: 1, paddingHorizontal: 9, justifyContent: "center" }}>
                {message(<View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: props.accent }} />, "90%")}
                {message(<View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: "#c3b7ad" }} />, "74%")}
            </View>
        </View>
    );
}

function GradientSample(props: { colors: readonly string[]; angle: number; }) {
    const { View } = getReactNative();
    return (
        <View style={{ height: 52, borderRadius: 6, overflow: "hidden" }}>
            <GradientFill colors={props.colors} angle={props.angle} />
        </View>
    );
}

/** 色の欄（# から始まる 6 けた） */
function HexInput(props: { key?: string | number; label: string; value: string; onChange: (value: string) => void; }) {
    const React = getReact();
    const { View, Text, TextInput } = getReactNative();
    const [text, setText] = React.useState(props.value);
    // 「もどす」などで外から値が変わったら、欄の文字も合わせる（打っている途中の、まだ色になっていない文字はそのまま）
    React.useEffect(() => {
        if (props.value.toLowerCase() !== text.toLowerCase()) setText(props.value);
    }, [props.value]);
    const valid = isHexColor(text);
    return (
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}>
            <View style={{ width: 30, height: 30, borderRadius: 7, backgroundColor: valid ? text : props.value, borderWidth: 1, borderColor: withAlpha(COLORS.text, 0.2) }} />
            <Text style={{ flex: 1, color: COLORS.text, fontSize: 14, marginLeft: 10 }}>{props.label}</Text>
            {TextInput ? <TextInput
                value={text}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={7}
                placeholder="#0f1530"
                placeholderTextColor={COLORS.muted}
                onChangeText={(value: string) => {
                    setText(value);
                    if (isHexColor(value)) props.onChange(value.toLowerCase());
                }}
                style={{ color: valid ? COLORS.text : COLORS.danger, fontSize: 14, fontFamily: "Menlo", width: 104, height: 36, textAlign: "center", borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.tile }}
            /> : <Text style={{ color: COLORS.muted }}>{props.value}</Text>}
        </View>
    );
}

/** 板（キットの surface）。見出しと右の小さな補足 */
function Panel(props: { title: string; meta?: string; children?: unknown; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ backgroundColor: COLORS.card, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, padding: 13, marginBottom: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: "700", letterSpacing: -0.5 }}>{props.title}</Text>
                {props.meta ? <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 11, maxWidth: "60%" }}>{props.meta}</Text> : null}
            </View>
            {props.children}
        </View>
    );
}

// ---- タブ ----

const TAB_ICONS: Record<CustomizeTab, IconName> = { theme: "theme", background: "background", type: "type", icon: "icon" };

/** 最後に開いていたタブ（もう一度開いたときに続きから） */
let lastTab: CustomizeTab = "theme";

/** 試験用：最初に開くタブ */
export function setCustomizeTabForTesting(tab: CustomizeTab) {
    lastTab = tab;
}

/** 下線のタブ（キットの tools） */
function TabBar(props: { value: CustomizeTab; onChange: (tab: CustomizeTab) => void; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: withAlpha(COLORS.text, 0.12), marginBottom: 14 }}>
            {CUSTOMIZE_TABS.map(tab => {
                const selected = tab === props.value;
                const color = selected ? COLORS.sel : COLORS.muted;
                return h(Pressable, { key: tab, onPress: () => props.onChange(tab), accessibilityRole: "tab", accessibilityState: { selected }, style: { flex: 1 } },
                    <View style={{ alignItems: "center", paddingTop: 4, paddingBottom: 8 }}>
                        <Icon name={TAB_ICONS[tab]} size={20} color={color} active={selected} />
                        <Text style={{ color, fontSize: 12, fontWeight: selected ? "700" : "500", marginTop: 4 }}>{TAB_LABELS[tab]}</Text>
                    </View>,
                    <View style={{ height: 3, marginHorizontal: 10, borderRadius: 2, marginBottom: -1, backgroundColor: selected ? COLORS.sel : "transparent" }} />);
            })}
        </View>
    );
}

// ---- 各タブの中身 ----

const THEME_ORDER = Object.keys(THEME_LABELS) as PresetName[];
const GRADIENT_ORDER = Object.keys(GRADIENT_LABELS) as GradientPresetName[];
type ThemeChoice = PresetName | "custom" | "discord";

/** テーマ：色の組み合わせ・自分で選ぶ色・共有コード */
function ThemeTab(props: { theme: ThemeSettings; onNotice: (text: string) => void; }) {
    const React = getReact();
    const { View } = getReactNative();
    const { theme } = props;
    const [open, setOpen] = React.useState(false);
    const all: ThemeChoice[] = [...THEME_ORDER, "custom", "discord"];
    const shown = visibleKeys(all, open, theme.preset);
    const colorsOf = (id: ThemeChoice) => id === "custom" ? { base: theme.customBase, accent: theme.customAccent } : id === "discord" ? { base: "#313338", accent: "#5865f2" } : PRESETS[id];
    return (
        <View>
            <Panel title="テーマ" meta={`選択中：${themeName(theme.preset)}`}>
                <CardGrid>
                    {shown.map(id => h(ChoiceCard, { key: id, label: themeName(id), selected: theme.preset === id, onPress: () => pickDraft({ preset: id }) },
                        <ThemeSample base={colorsOf(id).base} accent={colorsOf(id).accent} />))}
                </CardGrid>
                <GhostButton label={open ? "たたむ" : "すべてのプリセットを表示"} onPress={() => setOpen(!open)} />
                {theme.preset === "custom" ? (
                    <View style={{ marginTop: 16 }}>
                        <HexInput key="base" label="背景の色" value={theme.customBase} onChange={value => pickDraft({ customBase: value })} />
                        <HexInput key="accent" label="アクセントの色" value={theme.customAccent} onChange={value => pickDraft({ customAccent: value })} />
                        <GhostButton label="Nexcord の色に戻す" onPress={() => pickDraft({ customBase: THEME_DEFAULTS.customBase, customAccent: THEME_DEFAULTS.customAccent })} />
                    </View>
                ) : null}
                {theme.preset === "discord" ? <Subtle top={10}>Discord 標準のときは、背景の写真とグラデーションは使えません。</Subtle> : null}
            </Panel>
            <ChatStylePanel theme={theme} />
            <Panel title="テーマを共有" meta="NX1 コード">
                <ShareCodeGroup onNotice={props.onNotice} />
            </Panel>
        </View>
    );
}

/** テーマのタブ：チャットの見た目（メンションの行・リアクション・入力欄の色） */
function ChatStylePanel(props: { theme: ThemeSettings; }) {
    const { View, Text, Pressable } = getReactNative();
    const { theme } = props;
    const off = theme.preset === "discord";
    return (
        <Panel title="チャットの見た目" meta={off ? "Discord 標準" : CHAT_STYLE_LABELS[theme.chatStyle].label}>
            {CHAT_STYLES.map((style: ChatStyle) => {
                const selected = !off && theme.chatStyle === style;
                const look = CHAT_STYLE_LABELS[style];
                return h(Pressable, { key: style, onPress: () => !off && pickDraft({ chatStyle: style }), disabled: off, accessibilityRole: "button", accessibilityLabel: look.label, accessibilityState: { selected }, style: ({ pressed }: { pressed: boolean; }) => ({ marginBottom: 8, opacity: off ? 0.5 : pressed ? 0.75 : 1 }) },
                    <View style={{ flexDirection: "row", alignItems: "center", borderRadius: 11, borderWidth: selected ? 2 : 1, borderColor: selected ? COLORS.sel : withAlpha(COLORS.text, 0.14), backgroundColor: COLORS.tile, padding: selected ? 7 : 8 }}>
                        <ChatSample theme={{ ...theme, chatStyle: style }} />
                        <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: "700" }}>{look.label}</Text>
                            <Text style={{ color: COLORS.muted, fontSize: 11.5, lineHeight: 16, marginTop: 2 }}>{look.note}</Text>
                        </View>
                        {selected ? <View style={{ marginLeft: 6 }}><CheckMark size={18} /></View> : null}
                    </View>);
            })}
            <Subtle top={2}>{off
                ? "テーマが「Discord 標準」のときは、チャットも Discord の色です。"
                : "メンションされた行・@ の札・リアクション・入力欄の色を、テーマのアクセントでそろえます。入力中は入力欄の枠が光ります。"}</Subtle>
        </Panel>
    );
}

/** グラデーションの色の組（自分で選ぶ色は [はじめ, まんなか, おわり]。まんなかは空でもよい） */
function customStops(theme: ThemeSettings) {
    const saved = theme.gradientCustom;
    return saved.length >= 3 ? [saved[0], saved[1], saved[2]] : [saved[0] ?? "#38c8f0", "", saved[1] ?? "#a66bff"];
}

function GradientPicker(props: { theme: ThemeSettings; }) {
    const React = getReact();
    const { View } = getReactNative();
    const { theme } = props;
    const [open, setOpen] = React.useState(false);
    const custom = customStops(theme);
    const setCustom = (index: number, value: string) => {
        const next = [...custom];
        next[index] = value;
        pickDraft({ gradientCustom: next, gradientPreset: "custom" });
    };
    const all: (GradientPresetName | "custom")[] = [...GRADIENT_ORDER, "custom"];
    const shown = visibleKeys(all, open, theme.gradientPreset);
    return (
        <View>
            <CardGrid>
                {shown.map(id => h(ChoiceCard, { key: id, label: id === "custom" ? "カスタム" : GRADIENT_LABELS[id], selected: theme.gradientPreset === id, onPress: () => pickDraft({ gradientPreset: id }) },
                    <GradientSample colors={id === "custom" ? custom.filter(Boolean) : GRADIENT_PRESETS[id]} angle={theme.gradientAngle} />))}
            </CardGrid>
            <GhostButton label={open ? "たたむ" : "すべてのプリセットを表示"} onPress={() => setOpen(!open)} />
            <Details title="向きとカスタム色">
                <Slider label="グラデーションの向き" value={theme.gradientAngle} min={0} max={360} step={15} unit="°" onChange={v => pickDraft({ gradientAngle: v })} />
                <HexInput key="a" label="はじめの色" value={custom[0]} onChange={value => setCustom(0, value)} />
                <HexInput key="b" label="まんなかの色" value={custom[1] || "#7c8cff"} onChange={value => setCustom(1, value)} />
                <HexInput key="c" label="おわりの色" value={custom[2]} onChange={value => setCustom(2, value)} />
                {custom[1] ? <GhostButton label="まんなかの色を使わない（2 色にする）" onPress={() => setCustom(1, "")} /> : null}
                <Subtle top={8}>色を変えると「カスタム」になります。Discord のグラデーションの仕組みを借りますが、この iPhone の中だけで、アカウントの設定は変えません。</Subtle>
            </Details>
        </View>
    );
}

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };

/** 背景の種類の札の絵（いまの色・グラデーション・写真で描く） */
function ModeVisual(props: { mode: BackgroundMode; theme: ThemeSettings; }) {
    const { View, Image } = getReactNative();
    const { theme, mode } = props;
    const { base, accent } = themeColors(theme);
    const photo = theme.images.includes(theme.activeImage) ? theme.activeImage : theme.images[0];
    const gradient = <GradientFill colors={gradientColorsFor(theme)} angle={theme.gradientAngle} />;
    let inner: unknown;
    if (mode === "solid") {
        inner = (
            <View style={{ ...FILL, backgroundColor: base }}>
                <View style={{ position: "absolute", left: 8, top: 10, width: "46%", height: 4, borderRadius: 2, backgroundColor: "rgba(255, 255, 255, 0.5)" }} />
                <View style={{ position: "absolute", left: 8, top: 19, width: "30%", height: 4, borderRadius: 2, backgroundColor: accent }} />
            </View>
        );
    } else if (mode === "gradient") {
        inner = gradient;
    } else {
        inner = (
            <View style={{ ...FILL, backgroundColor: mix(base, "black", 0.35), alignItems: "center", justifyContent: "center" }}>
                {photo && Image ? h(Image, { source: { uri: imageUri(photo) }, resizeMode: "cover", style: FILL }) : null}
                {mode === "mix" ? <View style={{ ...FILL, opacity: photo ? 0.5 : 0.85 }}>{gradient}</View> : null}
                {photo ? null : <Icon name="photo" size={18} color="#ffffff" />}
            </View>
        );
    }
    return <View style={{ height: 46, borderRadius: 7, overflow: "hidden" }}>{inner}</View>;
}

/** 背景の種類（単色・グラデーション・写真・写真＋グラデーション）を、絵の付いた 4 枚の札で選ぶ */
function ModePicker(props: { theme: ThemeSettings; value: BackgroundMode; onChange: (mode: BackgroundMode) => void; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 16 }}>
            {BACKGROUND_MODES.map(mode => {
                const selected = mode === props.value;
                return h(Pressable, { key: mode, onPress: () => props.onChange(mode), accessibilityRole: "button", accessibilityLabel: MODE_LABELS[mode], accessibilityState: { selected }, style: ({ pressed }: { pressed: boolean; }) => ({ width: "23.5%", opacity: pressed ? 0.75 : 1 }) },
                    <View style={{ borderRadius: 10, borderWidth: selected ? 2 : 1, borderColor: selected ? COLORS.sel : withAlpha(COLORS.text, 0.14), backgroundColor: COLORS.tile, padding: selected ? 3 : 4 }}>
                        <ModeVisual mode={mode} theme={props.theme} />
                        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: selected ? COLORS.text : COLORS.muted, fontSize: 11.5, fontWeight: selected ? "700" : "600", textAlign: "center", marginTop: 6, marginBottom: 2 }}>{MODE_SHORT[mode]}</Text>
                    </View>);
            })}
        </View>
    );
}

/** 写真＋グラデーション：重ねる濃さと、重ねるグラデーション */
function OverlayGroup(props: { theme: ThemeSettings; }) {
    const { View, Text } = getReactNative();
    const { theme } = props;
    return (
        <View style={{ marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderTopColor: withAlpha(COLORS.text, 0.1) }}>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700", letterSpacing: -0.3 }}>重ねるグラデーション</Text>
            <Subtle top={3}>写真の上に、選んだグラデーションを重ねます。チャットや一覧の地も、この色に合わせて透けます。</Subtle>
            <View style={{ marginTop: 12 }}>
                <Slider label="グラデーションの濃さ" value={theme.gradientOverlay} min={OVERLAY_RANGE.min} max={OVERLAY_RANGE.max} step={5} unit="%" onChange={v => pickDraft({ gradientOverlay: v })} />
            </View>
            <GradientPicker theme={theme} />
        </View>
    );
}

/** 背景：種類（単色・グラデーション・写真・写真＋グラデーション）を選んで、その中身を出す */
function BackgroundTab(props: { theme: ThemeSettings; onNotice: (text: string) => void; onPickTheme: () => void; }) {
    const { View, Text } = getReactNative();
    const { theme } = props;
    const mode = draftMode();
    return (
        <Panel title="背景" meta={MODE_LABELS[mode]}>
            <ModePicker theme={theme} value={mode} onChange={pickMode} />
            {mode === "solid" ? (
                <View>
                    <View style={{ borderRadius: 10, backgroundColor: COLORS.tile, borderWidth: 1, borderColor: COLORS.border, padding: 12, marginBottom: 10 }}>
                        <Text style={{ color: COLORS.text, fontSize: 13, lineHeight: 20 }}>{`テーマ「${themeName(theme.preset)}」の背景色を使用中です。`}</Text>
                    </View>
                    <GhostButton label="テーマを選ぶ" onPress={props.onPickTheme} />
                </View>
            ) : null}
            {mode === "gradient" ? <GradientPicker theme={theme} /> : null}
            {usesPhoto(mode) ? <BackgroundPhotos onNotice={props.onNotice} /> : null}
            {mode === "mix" ? <OverlayGroup theme={theme} /> : null}
            <NotYetOnIOS />
        </Panel>
    );
}

function FontTab(props: { theme: ThemeSettings; }) {
    return (
        <Panel title="フォント" meta={IOS_FONTS.find(f => f.family === props.theme.font)?.ja ?? "Discord のまま"}>
            <FontGroup />
        </Panel>
    );
}

/** ホーム画面のアプリのアイコン（4 列） */
function IconTab() {
    const { View, Text, Pressable, Image } = getReactNative();
    const current = draftIcon();
    const usable = canSetAppIcon();
    const label = APP_ICONS.find(i => i.id === current)?.label;
    return (
        <Panel title="アプリのアイコン" meta={label ? `選択中：${label}` : undefined}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -3.5 }}>
                {APP_ICONS.map(icon => {
                    const selected = icon.id === current;
                    return h(Pressable, { key: icon.id, onPress: () => usable && pickIcon(icon.id), accessibilityRole: "button", accessibilityLabel: icon.label, accessibilityState: { selected }, style: { width: "25%", padding: 3.5, opacity: usable ? 1 : 0.5 } },
                        <View style={{ borderRadius: 11, borderWidth: selected ? 2 : 1, borderColor: selected ? COLORS.sel : withAlpha(COLORS.text, 0.14), backgroundColor: COLORS.tile, paddingTop: selected ? 7 : 8, paddingHorizontal: selected ? 5 : 6, paddingBottom: 5, alignItems: "center" }}>
                            {Image ? h(Image, { source: { uri: iconPreviewUri(icon.id) }, style: { width: "100%", aspectRatio: 1, maxWidth: 64, borderRadius: 13 } }) : <View style={{ width: 52, height: 52, borderRadius: 12, backgroundColor: icon.accent }} />}
                            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, minHeight: 18 }}>
                                <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 11, fontWeight: "600" }}>{icon.label}</Text>
                                {selected ? <View style={{ marginLeft: 3 }}><CheckMark size={13} /></View> : null}
                            </View>
                        </View>);
                })}
            </View>
            <Subtle top={8}>{usable ? "保存すると、ホーム画面の Nexcord のアイコンが替わります（iOS の確認が出ます）。" : "アイコンを替えるには、新しい IPA を入れ直してください。"}</Subtle>
        </Panel>
    );
}

/** カスタマイズのページの中身（頭の部分は SettingsPanel が出す） */
export function CustomizeSection(props: { onNotice: (text: string) => void; initialTab?: CustomizeTab; }) {
    const React = getReact();
    const { View } = getReactNative();
    useDraftVersion();
    const theme = draftTheme();
    const [tab, setTab] = React.useState<CustomizeTab>(props.initialTab ?? lastTab);
    const choose = (next: CustomizeTab) => {
        lastTab = next;
        setTab(next);
    };

    let panel: unknown;
    if (tab === "theme") panel = <ThemeTab theme={theme} onNotice={props.onNotice} />;
    else if (tab === "background") panel = <BackgroundTab theme={theme} onNotice={props.onNotice} onPickTheme={() => choose("theme")} />;
    else if (tab === "type") panel = <FontTab theme={theme} />;
    else panel = <IconTab />;

    return (
        <View>
            <TabBar value={tab} onChange={choose} />
            <CustomizePreview theme={theme} icon={tab === "icon" ? draftIcon() : undefined} />
            {panel}
        </View>
    );
}

/** 帯の高さ（ScrollView の下をこれだけあける） */
export const COMMIT_BAR_HEIGHT = 76;

/** 下に固定の帯：いまの様子・もどす・保存 */
export function CommitBar(props: { onNotice: (text: string) => void; }) {
    const { View, Text, Pressable } = getReactNative();
    useDraftVersion();
    const dirty = hasDraft();
    const saving = isSaving();
    const save = async () => {
        const result = await saveDraft();
        if (!result.reload) return;
        const g = globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown; };
        // 「保存しました」を一瞬見せてから再読み込みする
        const run = () => { if (!reloadDiscord()) props.onNotice(RELOAD_FAILED); };
        if (g.setTimeout) g.setTimeout(run, 450);
        else run();
    };
    const button = (label: string, onPress: () => void, primary: boolean) => h(Pressable, {
        onPress, disabled: !dirty || saving, accessibilityRole: "button",
        style: ({ pressed }: { pressed: boolean; }) => ({ opacity: !dirty || saving ? 0.45 : pressed ? 0.8 : 1, marginLeft: 8 })
    },
        <View style={{ minHeight: 42, paddingHorizontal: primary ? 22 : 16, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: primary ? COLORS.sel : "transparent", borderWidth: 1, borderColor: primary ? COLORS.sel : withAlpha(COLORS.text, 0.26) }}>
            <Text style={{ color: primary ? COLORS.onSel : COLORS.text, fontSize: 14, fontWeight: "700" }}>{label}</Text>
        </View>);
    return (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, borderTopWidth: 1, borderTopColor: withAlpha(COLORS.text, 0.1), backgroundColor: COLORS.card, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24, flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", paddingRight: 6 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, marginRight: 7, backgroundColor: dirty ? COLORS.sel : withAlpha(COLORS.text, 0.25) }} />
                <Text numberOfLines={2} style={{ flex: 1, color: COLORS.muted, fontSize: 12, lineHeight: 16 }}>{draftStatus()}</Text>
            </View>
            {button("もどす", discardDraft, false)}
            {button(saving ? "保存中…" : "保存", () => { void save(); }, true)}
        </View>
    );
}

void h;

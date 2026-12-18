/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 nexcordTheme/components.tsx（BackgroundGallery・ShareCode）と fontPicker.tsx の移植。
 * 形は Nexcord-Settings-Kit に合わせてある。
 */

// カスタマイズの画面の部品：背景の写真（背景のタブ）・フォント（フォントのタブ）・共有コード（テーマのタブ）・iOS 版でできないこと。
// 選んだものは下書き（customizeDraft）に置き、下の帯の「保存」で設定に書く。

import { cancelTweakRequests } from "../native/commands";
import { canPickImage, imageUri, isLocalImage, pickBackgroundImage } from "../native/media";
import { copyToClipboard, readClipboard } from "../native/modules";
import type { ThemeSettings } from "../theme";
import { encodeShareCode, IMAGE_FITS, imageActive, IOS_FONTS, isImageUrl, MAX_IMAGES, readShareCode, ROTATIONS, themeShareData } from "../theme/extras";
import { gradientColorsFor } from "../theme/gradient";
import { CheckMark, Details, GhostButton, Pills, Slider, Subtle } from "./controls";
import { draftTheme, pickDraft } from "./customizeDraft";
import { visibleKeys } from "./customizeModel";
import { Icon } from "./icons";
import { COLORS, tones, withAlpha } from "./panelColors";
import { getReact, getReactNative, h } from "./react";

interface ExtrasProps { onNotice: (text: string) => void; }

/** 入力の欄（キットの input）と、右のボタン */
export function TextField(props: { value: string; onChange: (v: string) => void; placeholder: string; url?: boolean; mono?: boolean; onSubmit?: () => void; button?: { label: string; onPress: () => void; }; second?: { label: string; onPress: () => void; }; }) {
    const { View, TextInput } = getReactNative();
    if (!TextInput) return null;
    return (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
            <TextInput
                value={props.value}
                onChangeText={props.onChange}
                placeholder={props.placeholder}
                placeholderTextColor={withAlpha(COLORS.muted, 0.75)}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType={props.url ? "url" : "default"}
                returnKeyType="done"
                onSubmitEditing={props.onSubmit}
                style={{ flex: 1, color: COLORS.text, fontSize: 14, fontFamily: props.mono ? "Menlo" : undefined, height: 40, paddingHorizontal: 11, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.tile }}
            />
            {props.second ? <View style={{ marginLeft: 6 }}><GhostButton compact label={props.second.label} onPress={props.second.onPress} /></View> : null}
            {props.button ? <View style={{ marginLeft: 6 }}><GhostButton compact label={props.button.label} onPress={props.button.onPress} /></View> : null}
        </View>
    );
}

/** URL の画像を足す。だめなら理由を知らせて false */
function addImageUrl(value: string, onNotice: (text: string) => void) {
    const theme = draftTheme();
    const link = value.trim();
    if (!isImageUrl(link)) { onNotice("https:// で始まる画像の URL を入れてください。"); return false; }
    if (theme.images.includes(link)) { pickDraft({ activeImage: link }); return true; }
    if (theme.images.length >= MAX_IMAGES) { onNotice(`画像は ${MAX_IMAGES} 枚までです。いらない写真を長押しで外してください。`); return false; }
    pickDraft({ images: [...theme.images, link], activeImage: link });
    return true;
}

/** 写真を選ぶ大きな枠。選んでいる間は「やめる」を出す（返事が来ないときに待たされたままにしない） */
function PickBox(props: { busy: boolean; usable: boolean; onPress: () => void; onCancel: () => void; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View>
            {h(Pressable, { onPress: props.onPress, disabled: !props.usable || props.busy, accessibilityRole: "button", accessibilityLabel: "写真から選ぶ", style: ({ pressed }: { pressed: boolean; }) => ({ opacity: !props.usable ? 0.5 : pressed ? 0.7 : 1 }) },
                <View style={{ minHeight: 96, borderRadius: 11, borderWidth: 1, borderStyle: "dashed", borderColor: withAlpha(COLORS.text, 0.28), backgroundColor: COLORS.tile, alignItems: "center", justifyContent: "center", paddingVertical: 14 }}>
                    <Icon name="photo" size={26} color={COLORS.sel} />
                    <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: "700", marginTop: 7 }}>{props.busy ? "写真を読み込んでいます…" : "写真から選ぶ"}</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 11, marginTop: 3 }}>{props.usable ? "写真はこの iPhone の中にだけ保存されます" : "新しい IPA（NexcordTweak 0.0.15 以上）が必要です"}</Text>
                </View>)}
            {props.busy ? h(Pressable, { onPress: props.onCancel, hitSlop: 8, accessibilityRole: "button", accessibilityLabel: "写真を選ぶのをやめる", style: { alignSelf: "center", marginTop: 8, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, backgroundColor: tones().field } },
                <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "600" }}>やめる</Text>) : null}
        </View>
    );
}

/** 背景のタブ（写真）：写真を選ぶ・並べた写真から選ぶ・URL・シェード・見せ方 */
export function BackgroundPhotos(props: ExtrasProps) {
    const React = getReact();
    const { View, Text, Pressable, Image } = getReactNative();
    const theme = draftTheme();
    const [picking, setPicking] = React.useState(false);
    const [url, setUrl] = React.useState("");
    const usable = canPickImage();
    const active = imageActive(theme);

    const removeImage = (link: string) => {
        const images = theme.images.filter(u => u !== link);
        pickDraft({ images, activeImage: theme.activeImage === link ? images[0] ?? "" : theme.activeImage });
    };
    const pickPhoto = async () => {
        if (picking) return;
        if (theme.images.length >= MAX_IMAGES) return props.onNotice(`画像は ${MAX_IMAGES} 枚までです。いらない写真を長押しで外してください。`);
        setPicking(true);
        try {
            const result = await pickBackgroundImage();
            if ("ref" in result) {
                // 選んでいる間に下書きが変わっているかもしれないので、読み直してから足す
                const now = draftTheme();
                pickDraft({ images: [...now.images, result.ref].slice(0, MAX_IMAGES), activeImage: result.ref });
            } else if (result.error !== "cancelled") {
                props.onNotice(result.error === "unsupported" ? "写真を選ぶには、新しい IPA（NexcordTweak 0.0.15 以上）が必要です。" : `写真を入れられませんでした（${result.error || "不明なエラー"}）。`);
            }
        } finally {
            setPicking(false);
        }
    };
    const addUrl = () => { if (addImageUrl(url, props.onNotice)) setUrl(""); };

    return (
        <View>
            {theme.preset === "discord" ? <Subtle>テーマが「Discord 標準」のときは、写真は使えません。テーマのタブで色を選んでください。</Subtle> : null}
            <PickBox busy={picking} usable={usable} onPress={pickPhoto} onCancel={() => { cancelTweakRequests("pickImage"); setPicking(false); }} />
            {theme.images.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 10, marginRight: -8 }}>
                    {theme.images.map(link => {
                        const selected = theme.activeImage === link;
                        return h(Pressable, { key: link, onPress: () => pickDraft({ activeImage: link }), onLongPress: () => removeImage(link), accessibilityLabel: selected ? "使っている写真" : "写真", style: { marginRight: 8, marginBottom: 8 } },
                            <View style={{ width: 74, height: 54, borderRadius: 8, overflow: "hidden", borderWidth: selected ? 2 : 1, borderColor: selected ? COLORS.sel : COLORS.border, backgroundColor: COLORS.tile }}>
                                {Image ? h(Image, { source: { uri: imageUri(link) }, style: { width: "100%", height: "100%", opacity: selected ? 1 : 0.7 }, resizeMode: "cover" }) : null}
                                {isLocalImage(link) ? null : <View style={{ position: "absolute", left: 4, bottom: 4, paddingHorizontal: 4, borderRadius: 4, backgroundColor: "rgba(0,0,0,0.6)" }}><Text style={{ color: "#ffffff", fontSize: 9, fontWeight: "700" }}>URL</Text></View>}
                                {selected ? <View style={{ position: "absolute", right: 4, top: 4 }}><CheckMark size={16} /></View> : null}
                            </View>);
                    })}
                </View>
            ) : null}
            {theme.images.length > 1 ? <Subtle>押すと切り替え、長押しで一覧から外します。</Subtle> : null}

            {active ? <View style={{ marginTop: 16 }}><Slider label="写真にかけるシェード" value={theme.dim} min={0} max={90} step={5} unit="%" onChange={v => pickDraft({ dim: v })} /></View> : null}
            {active ? <GhostButton label="この写真をはずす" onPress={() => removeImage(theme.activeImage)} /> : null}

            <Details title="URL から読み込み">
                <TextField value={url} onChange={setUrl} placeholder="https://" url onSubmit={addUrl}
                    second={{ label: "貼り付け", onPress: () => { readClipboard().then(v => v && setUrl(v.trim())); } }}
                    button={{ label: "読み込み", onPress: addUrl }} />
            </Details>
            {active ? (
                <Details title="写真の見せ方">
                    <Pills label="合わせ方" options={IMAGE_FITS} value={theme.imageFit} onChange={v => pickDraft({ imageFit: v })} />
                    <Slider label="ぼかし" value={theme.blur} min={0} max={30} step={1} unit="px" onChange={v => pickDraft({ blur: v })} />
                    <Slider label="パネルの濃さ" hint="チャットや一覧の背景を、写真の上でどれくらい濃くするか" value={theme.panelOpacity} min={0} max={100} step={5} unit="%" onChange={v => pickDraft({ panelOpacity: v })} />
                    {theme.images.length >= 2 ? <Pills label="写真を自動で切り替える" options={ROTATIONS} value={theme.rotation} onChange={v => pickDraft({ rotation: v })} /> : null}
                </Details>
            ) : null}
        </View>
    );
}

const FONT_CHOICES = [{ family: "", ja: "Discord のまま", group: "標準" }, ...IOS_FONTS];

/** フォントのタブ：フォントと字の間 */
export function FontGroup() {
    const React = getReact();
    const { View, Text, Pressable } = getReactNative();
    const theme = draftTheme();
    const [open, setOpen] = React.useState(false);
    const shown = visibleKeys(FONT_CHOICES.map(f => f.family), open, theme.font, 6);
    return (
        <View>
            {shown.map(family => {
                const font = FONT_CHOICES.find(f => f.family === family)!;
                const selected = theme.font === family;
                return h(Pressable, { key: family || "none", onPress: () => pickDraft({ font: family }), accessibilityRole: "button", accessibilityState: { selected }, style: { marginBottom: 7 } },
                    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, borderWidth: selected ? 2 : 1, borderColor: selected ? COLORS.sel : COLORS.border, backgroundColor: COLORS.tile }}>
                        <View style={{ flex: 1 }}>
                            <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 16, fontFamily: family || undefined }}>{font.ja}</Text>
                            <Text style={{ color: COLORS.muted, fontSize: 10, marginTop: 1 }}>{font.group}</Text>
                        </View>
                        {selected ? <CheckMark size={18} /> : null}
                    </View>);
            })}
            <GhostButton label={open ? "たたむ" : "すべてのフォントを表示"} onPress={() => setOpen(!open)} />
            <View style={{ marginTop: 18 }}>
                <Slider label="字の間" value={theme.fontSpacing} min={0} max={20} step={1} format={v => v ? `${(v / 100).toFixed(2)} 字` : "標準"} onChange={v => pickDraft({ fontSpacing: v })} />
            </View>
            <Subtle>iPhone に入っているフォントから選びます（Google のフォントは iOS では読み込めません）。メッセージの本文など、変わらない場所もあります。</Subtle>
        </View>
    );
}

/** テーマのタブ：テーマの共有コード（Windows 版の NX1. のコードも読める） */
export function ShareCodeGroup(props: ExtrasProps) {
    const React = getReact();
    const { View } = getReactNative();
    const [code, setCode] = React.useState("");
    const load = () => {
        const result = readShareCode(code);
        if (!result) return props.onNotice("テーマのコードを読めませんでした。");
        pickDraft(result.patch as Partial<ThemeSettings>);
        setCode("");
        props.onNotice(`テーマのコードを読み込みました（${result.count} 項目）。「保存」で反映されます。`);
    };
    return (
        <View>
            <GhostButton icon="copy" label="自分のテーマのコードをコピー" onPress={() => {
                props.onNotice(copyToClipboard(encodeTheme(draftTheme())) ? "テーマのコードをコピーしました。" : "コピーできませんでした。");
            }} />
            <View style={{ marginTop: 10 }}>
                <TextField value={code} onChange={setCode} placeholder="NX1.…" mono onSubmit={load}
                    second={{ label: "貼り付け", onPress: () => { readClipboard().then(v => v && setCode(v.trim())); } }}
                    button={{ label: "読み込む", onPress: load }} />
            </View>
            <Subtle top={8}>色・グラデーション・フォントなどを短い文字にして交換できます。Windows 版のコードも読めます。写真そのものは入りません。</Subtle>
        </View>
    );
}

/** 背景のタブのいちばん下：iOS 版でまだできないこと */
export function NotYetOnIOS() {
    return (
        <Details title="iOS 版ではまだ使えないもの">
            <Subtle>
                角の丸み{"\n"}
                グラデーションの形（円・回転・やわらかく混ぜる）と、ゆっくり動かすこと{"\n"}
                写真の上にグラデーションを重ねること{"\n"}
                Google のフォントと、パソコンに入っているフォント{"\n"}
                写真から色を作ること
            </Subtle>
            <Subtle top={6}>共有コードには入っているので、Windows 版とコードを行き来しても消えません。</Subtle>
        </Details>
    );
}

/** 共有コードを作る（Windows 版と同じ形） */
export function encodeTheme(theme: ThemeSettings) {
    return encodeShareCode(themeShareData(theme as unknown as Record<string, unknown>, gradientColorsFor(theme)));
}

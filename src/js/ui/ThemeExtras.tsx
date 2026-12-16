/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 nexcordTheme/components.tsx（BackgroundGallery・ShareCode）と fontPicker.tsx の移植。
 */

// カスタマイズの画面の部品：背景の写真と写真の見せ方（背景のタブ）・フォント（フォントのタブ）・共有コード（テーマのタブ）・iOS 版でできないこと

import { canPickImage, deleteLocalImage, imageUri, isLocalImage, pickBackgroundImage } from "../native/media";
import { copyToClipboard, readClipboard } from "../native/modules";
import { themeSettings, type ThemeSettings } from "../theme";
import { encodeShareCode, IMAGE_FITS, imageActive, IOS_FONTS, isImageUrl, MAX_IMAGES, readShareCode, ROTATIONS, SLIDERS, themeShareData } from "../theme/extras";
import { gradientColorsFor } from "../theme/gradient";
import { Cell, ChoiceChips, Glyph, Group, StepSlider } from "./controls";
import { COLORS, tones } from "./panelColors";
import { getReact, getReactNative, h } from "./react";

type Pick = (patch: Partial<ThemeSettings>) => void;
interface ExtrasProps { pick: Pick; onNotice: (text: string) => void; }

/** URL の画像を足す。だめなら理由を知らせて false */
function addImageUrl(value: string, { pick, onNotice }: ExtrasProps) {
    const theme = themeSettings();
    const link = value.trim();
    if (!isImageUrl(link)) { onNotice("https:// で始まる画像の URL を入れてください。"); return false; }
    if (theme.images.includes(link)) { onNotice("その画像はもう入っています。"); return false; }
    if (theme.images.length >= MAX_IMAGES) { onNotice(`画像は ${MAX_IMAGES} 枚までです。`); return false; }
    pick({ images: [...theme.images, link], activeImage: link });
    return true;
}

/** 入力の欄と、右の小さな文字のボタン */
function InputRow(props: { value: string; onChange: (v: string) => void; placeholder: string; url?: boolean; actions: { label: string; onPress: () => void; strong?: boolean; }[]; onSubmit?: () => void; }) {
    const { View, Text, TextInput, Pressable } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 }}>
            {TextInput ? <TextInput
                value={props.value}
                onChangeText={props.onChange}
                placeholder={props.placeholder}
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType={props.url ? "url" : "default"}
                onSubmitEditing={props.onSubmit}
                style={{ flex: 1, color: COLORS.text, fontSize: 15, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: tones().field }}
            /> : null}
            {props.actions.map(action => h(Pressable, { key: action.label, onPress: action.onPress, hitSlop: 6 },
                <Text style={{ color: COLORS.accent, fontSize: 15, fontWeight: action.strong ? "600" : "400", marginLeft: 12 }}>{action.label}</Text>))}
        </View>
    );
}

/** 名前と、その下の部品（目盛り・選択肢）を縦に置く行 */
function Field(props: { label: string; hint?: string; children?: unknown; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ paddingHorizontal: 16, paddingVertical: 11 }}>
            <Text style={{ color: COLORS.text, fontSize: 16 }}>{props.label}</Text>
            {props.hint ? <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>{props.hint}</Text> : null}
            {props.children}
        </View>
    );
}

/** 背景のタブ：背景の写真（写真から選ぶ・並べた写真を押して切り替え・長押しで消す） */
export function BackgroundPhotos(props: ExtrasProps) {
    const React = getReact();
    const { View, Text, Pressable, Image } = getReactNative();
    const theme = themeSettings();
    const [picking, setPicking] = React.useState(false);
    const [url, setUrl] = React.useState("");
    const canPick = canPickImage();

    const removeImage = (link: string) => {
        const images = theme.images.filter(u => u !== link);
        props.pick({ images, activeImage: theme.activeImage === link ? images[0] ?? "" : theme.activeImage });
        deleteLocalImage(link);
    };
    const pickPhoto = async () => {
        if (picking) return;
        if (theme.images.length >= MAX_IMAGES) return props.onNotice(`画像は ${MAX_IMAGES} 枚までです。`);
        setPicking(true);
        try {
            const result = await pickBackgroundImage();
            if ("ref" in result) {
                // 選んでいる間に設定が変わっているかもしれないので、読み直してから足す
                const now = themeSettings();
                props.pick({ images: [...now.images, result.ref].slice(0, MAX_IMAGES), activeImage: result.ref });
                props.onNotice("写真を背景にしました。Discord を再読み込みすると、パネルが透けて見えます。");
            } else if (result.error !== "cancelled") {
                props.onNotice(result.error === "unsupported" ? "写真を選ぶには、新しい IPA（NexcordTweak 0.0.15 以上）が必要です。" : `写真を入れられませんでした（${result.error || "不明なエラー"}）。`);
            }
        } finally {
            setPicking(false);
        }
    };

    const footer = theme.preset === "discord"
        ? "テーマが「Discord 標準」のときは、背景の写真は使えません。"
        : theme.images.length
            ? "押すと使う／使わない、長押しで消します。写真はこの iPhone の中にだけ保存されます。"
            : "写真はこの iPhone の中にだけ保存され、どこにも送られません。";

    return (
        <Group title="背景の写真" aside={imageActive(theme) ? "使っている" : undefined} footer={footer} inset={52}>
            {canPick
                ? <Cell title={picking ? "写真を選んでいます…" : "写真から選ぶ"} tone="accent" icon={<Glyph name="photo" size={22} color={COLORS.accent} />} onPress={pickPhoto} dim={picking} />
                : <Cell title="写真から選ぶ" subtitle="新しい IPA（NexcordTweak 0.0.15 以上）が必要です" icon={<Glyph name="photo" size={22} color={COLORS.muted} />} dim />}
            {canPick ? null : <InputRow value={url} onChange={setUrl} placeholder="画像の URL（https://…）" url
                onSubmit={() => { if (addImageUrl(url, props)) setUrl(""); }}
                actions={[{ label: "追加", strong: true, onPress: () => { if (addImageUrl(url, props)) setUrl(""); } }]} />}
            {theme.images.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12, paddingVertical: 10 }}>
                    {theme.images.map(link => {
                        const active = theme.activeImage === link;
                        return h(Pressable, { key: link, onPress: () => props.pick({ activeImage: active ? "" : link }), onLongPress: () => removeImage(link), style: { margin: 4 } },
                            <View style={{ width: 96, height: 64, borderRadius: 10, overflow: "hidden", borderWidth: 2, borderColor: active ? COLORS.accent : "transparent", backgroundColor: tones().field }}>
                                {Image ? h(Image, { source: { uri: imageUri(link) }, style: { width: "100%", height: "100%", opacity: active ? 1 : 0.6 }, resizeMode: "cover" }) : null}
                                {isLocalImage(link) ? null : <View style={{ position: "absolute", left: 4, bottom: 4, paddingHorizontal: 5, borderRadius: 6, backgroundColor: "rgba(0,0,0,0.55)" }}><Text style={{ color: "#ffffff", fontSize: 10 }}>URL</Text></View>}
                            </View>);
                    })}
                </View>
            ) : null}
        </Group>
    );
}

/** 背景のタブ：写真の見せ方（画像の URL・合わせ方・暗さ・ぼかし・パネルの濃さ・自動の切り替え） */
export function BackgroundDetails(props: ExtrasProps) {
    const React = getReact();
    const { pick } = props;
    const theme = themeSettings();
    const [url, setUrl] = React.useState("");
    const using = imageActive(theme);
    const add = (value: string) => { if (addImageUrl(value, props)) setUrl(""); };
    return (
        <Group title="写真の見せ方" footer={using ? "パネルの濃さは、Discord を再読み込みすると反映されます。" : "画像を選ぶと、合わせ方や暗さを変えられます。"}>
            <InputRow value={url} onChange={setUrl} placeholder="画像の URL（https://…）" url onSubmit={() => add(url)}
                actions={[
                    { label: "貼り付け", onPress: () => { readClipboard().then(v => v && add(v)); } },
                    { label: "追加", strong: true, onPress: () => add(url) }
                ]} />
            {using ? <Field label="合わせ方"><ChoiceChips c={COLORS} options={IMAGE_FITS} value={theme.imageFit} onChange={v => pick({ imageFit: v })} /></Field> : null}
            {using ? <Field label="暗さ"><StepSlider c={COLORS} value={theme.dim} markers={[...SLIDERS.dim.markers]} unit={SLIDERS.dim.unit} onChange={v => pick({ dim: v })} /></Field> : null}
            {using ? <Field label="ぼかし"><StepSlider c={COLORS} value={theme.blur} markers={[...SLIDERS.blur.markers]} unit={SLIDERS.blur.unit} onChange={v => pick({ blur: v })} /></Field> : null}
            {using ? <Field label="パネルの濃さ" hint="チャットや一覧の背景を、画像の上でどれくらい濃くするか"><StepSlider c={COLORS} value={theme.panelOpacity} markers={[...SLIDERS.panelOpacity.markers]} step={5} unit={SLIDERS.panelOpacity.unit} onChange={v => pick({ panelOpacity: v })} /></Field> : null}
            {theme.images.length >= 2 ? <Field label="画像を自動で切り替える"><ChoiceChips c={COLORS} options={ROTATIONS} value={theme.rotation} onChange={v => pick({ rotation: v })} /></Field> : null}
        </Group>
    );
}

/** フォントのタブ：フォントと字の間 */
export function FontGroup(props: { pick: Pick; }) {
    const { View, Text, Pressable } = getReactNative();
    const theme = themeSettings();
    const field = tones().field;
    return (
        <Group title="フォント" footer="iPhone に入っているフォントから選びます（Google のフォントは iOS では読み込めません）。再読み込みで反映され、メッセージの本文など変わらない場所もあります。">
            <View style={{ flexDirection: "row", flexWrap: "wrap", padding: 12 }}>
                {[{ family: "", ja: "Discord のまま", group: "" }, ...IOS_FONTS].map(font => {
                    const selected = theme.font === font.family;
                    return h(Pressable, { key: font.family || "none", onPress: () => props.pick({ font: font.family }) },
                        <View style={{ paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8, margin: 4, backgroundColor: selected ? COLORS.accent : field }}>
                            <Text style={{ color: selected ? "#ffffff" : COLORS.text, fontSize: 14, fontFamily: font.family || undefined }}>{font.ja}</Text>
                        </View>);
                })}
            </View>
            <Field label="字の間" hint="文字の 100 分の 1 の単位">
                <StepSlider c={COLORS} value={theme.fontSpacing} markers={[...SLIDERS.fontSpacing.markers]} onChange={v => props.pick({ fontSpacing: v })} />
            </Field>
        </Group>
    );
}

/** テーマのタブ：テーマの共有コード（Windows 版の NX1. のコードも読める） */
export function ShareCodeGroup(props: ExtrasProps) {
    const React = getReact();
    const [code, setCode] = React.useState("");
    const load = () => {
        const result = readShareCode(code);
        if (!result) return props.onNotice("テーマのコードを読めませんでした。");
        props.pick(result.patch as Partial<ThemeSettings>);
        setCode("");
        props.onNotice(`テーマのコードを読み込みました（${result.count} 項目）。再読み込みで反映されます。`);
    };
    return (
        <Group title="テーマを共有" footer="色・グラデーション・フォントなどを短い文字にして交換できます。Windows 版のコードも読めます。画像そのものは入りません。" inset={52}>
            <Cell title="自分のテーマのコードをコピー" tone="accent" icon={<Glyph name="copy" size={22} color={COLORS.accent} />} onPress={() => {
                props.onNotice(copyToClipboard(encodeTheme(themeSettings())) ? "テーマのコードをコピーしました。" : "コピーできませんでした。");
            }} />
            <InputRow value={code} onChange={setCode} placeholder="NX1.…" onSubmit={load}
                actions={[
                    { label: "貼り付け", onPress: () => { readClipboard().then(v => v && setCode(v.trim())); } },
                    { label: "読み込む", strong: true, onPress: load }
                ]} />
        </Group>
    );
}

/** 背景のタブのいちばん下：iOS 版でまだできないこと */
export function NotYetOnIOS() {
    const { Text } = getReactNative();
    return (
        <Group title="iOS 版ではまだ使えないもの" footer="共有コードには入っているので、Windows 版とコードを行き来しても消えません。">
            <Text style={{ color: COLORS.muted, fontSize: 13, lineHeight: 20, paddingHorizontal: 16, paddingVertical: 12 }}>
                角の丸み{"\n"}
                グラデーションの形（円・回転・やわらかく混ぜる）と、ゆっくり動かすこと{"\n"}
                画像の上にグラデーションを重ねること{"\n"}
                Google のフォントと、パソコンに入っているフォント{"\n"}
                画像から色を作ること
            </Text>
        </Group>
    );
}

/** 共有コードを作る（Windows 版と同じ形） */
export function encodeTheme(theme: ThemeSettings) {
    return encodeShareCode(themeShareData(theme as unknown as Record<string, unknown>, gradientColorsFor(theme)));
}

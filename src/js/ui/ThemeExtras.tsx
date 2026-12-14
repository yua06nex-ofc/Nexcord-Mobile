/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 nexcordTheme/components.tsx（BackgroundGallery・ShareCode）と fontPicker.tsx の移植。
 */

// テーマの画面の後半：背景の画像・フォント・共有コード・iOS 版でできないこと

import { copyToClipboard, readClipboard } from "../native/modules";
import { themeSettings, type ThemeSettings } from "../theme";
import { encodeShareCode, IMAGE_FITS, imageActive, IOS_FONTS, isImageUrl, MAX_IMAGES, readShareCode, ROTATIONS, SLIDERS, themeShareData } from "../theme/extras";
import { gradientColorsFor } from "../theme/gradient";
import { ChoiceChips, StepSlider } from "./controls";
import { getReact, getReactNative, h } from "./react";

interface Colors { base: string; card: string; border: string; accent: string; text: string; muted: string; }
type SectionType = (p: { title: string; children?: unknown; }) => unknown;

export function ThemeExtras(props: { c: Colors; Section: SectionType; pick: (patch: Partial<ThemeSettings>) => void; onNotice: (text: string) => void; }) {
    const React = getReact();
    const { View, Text, Pressable, TextInput, Image } = getReactNative();
    const { c, Section, pick } = props;
    const theme = themeSettings();
    const [url, setUrl] = React.useState("");
    const [code, setCode] = React.useState("");
    const using = imageActive(theme);

    const addImage = (value: string) => {
        const link = value.trim();
        if (!isImageUrl(link)) return props.onNotice("https:// で始まる画像の URL を入れてください。");
        if (theme.images.includes(link)) return props.onNotice("その画像はもう入っています。");
        if (theme.images.length >= MAX_IMAGES) return props.onNotice(`画像は ${MAX_IMAGES} 枚までです。`);
        pick({ images: [...theme.images, link], activeImage: link });
        setUrl("");
    };
    const removeImage = (link: string) => {
        const images = theme.images.filter(u => u !== link);
        pick({ images, activeImage: theme.activeImage === link ? images[0] ?? "" : theme.activeImage });
    };
    const row = { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border };
    const label = (title: string, detail?: string) => (
        <View>
            <Text style={{ color: c.text, fontSize: 15 }}>{title}</Text>
            {detail ? <Text style={{ color: c.muted, fontSize: 12, marginTop: 2 }}>{detail}</Text> : null}
        </View>
    );
    const link = (title: string, onPress: () => void) => h(Pressable, { onPress, hitSlop: 6 },
        <Text style={{ color: c.accent, fontSize: 15, paddingHorizontal: 16, paddingVertical: 12 }}>{title}</Text>);

    return (
        <View>
            {h(Section, { title: "背景の画像（試験中）" },
                <Text style={{ color: c.muted, fontSize: 12, paddingHorizontal: 16, paddingTop: 10 }}>
                    好きな画像を Discord の背景にします。画像の URL（https://…）を入れてください。Discord の添付ファイルの URL は時間がたつと切れるので、画像を置いたサイトの URL がおすすめです。テーマが「Discord の色のまま」のときは使えません。
                </Text>,
                <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 }}>
                    {TextInput ? <TextInput
                        value={url}
                        onChangeText={setUrl}
                        placeholder="https://example.com/image.jpg"
                        placeholderTextColor={c.muted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="url"
                        onSubmitEditing={() => addImage(url)}
                        style={{ flex: 1, color: c.text, fontSize: 14, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: c.border }}
                    /> : null}
                    {h(Pressable, { onPress: () => { readClipboard().then(v => v && addImage(v)); }, hitSlop: 6 },
                        <Text style={{ color: c.accent, fontSize: 14, marginLeft: 10 }}>貼り付け</Text>)}
                    {h(Pressable, { onPress: () => addImage(url), hitSlop: 6 },
                        <Text style={{ color: c.accent, fontSize: 14, fontWeight: "700", marginLeft: 12 }}>追加</Text>)}
                </View>,
                theme.images.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12, paddingBottom: 6 }}>
                    {theme.images.map(link => h(Pressable, { key: link, onPress: () => pick({ activeImage: theme.activeImage === link ? "" : link }), onLongPress: () => removeImage(link), style: { margin: 4 } },
                        <View style={{ width: 92, height: 60, borderRadius: 10, overflow: "hidden", borderWidth: 2, borderColor: theme.activeImage === link ? c.accent : c.border }}>
                            {Image ? h(Image, { source: { uri: link }, style: { width: "100%", height: "100%" }, resizeMode: "cover" }) : null}
                        </View>))}
                </View> : null,
                theme.images.length ? <Text style={{ color: c.muted, fontSize: 12, paddingHorizontal: 16, paddingBottom: 10 }}>押すと使う／使わない、長押しで消します。いま：{using ? "使っている" : "使っていない"}</Text> : null,
                using ? <View style={row}>{label("画像の合わせ方")}<ChoiceChips c={c} options={IMAGE_FITS} value={theme.imageFit} onChange={v => pick({ imageFit: v })} /></View> : null,
                using ? <View style={row}>{label("画像の暗さ")}<StepSlider c={c} value={theme.dim} markers={[...SLIDERS.dim.markers]} unit={SLIDERS.dim.unit} onChange={v => pick({ dim: v })} /></View> : null,
                using ? <View style={row}>{label("画像のぼかし")}<StepSlider c={c} value={theme.blur} markers={[...SLIDERS.blur.markers]} unit={SLIDERS.blur.unit} onChange={v => pick({ blur: v })} /></View> : null,
                using ? <View style={row}>{label("パネルの濃さ", "チャットや一覧の背景を、画像の上でどれくらい濃くするか。変えたら再読み込みで反映")}<StepSlider c={c} value={theme.panelOpacity} markers={[...SLIDERS.panelOpacity.markers]} step={5} unit={SLIDERS.panelOpacity.unit} onChange={v => pick({ panelOpacity: v })} /></View> : null,
                theme.images.length >= 2 ? <View style={{ ...row, borderBottomWidth: 0 }}>{label("画像を自動で切り替える")}<ChoiceChips c={c} options={ROTATIONS} value={theme.rotation} onChange={v => pick({ rotation: v })} /></View> : null
            )}

            {h(Section, { title: "フォント（試験中）" },
                <Text style={{ color: c.muted, fontSize: 12, paddingHorizontal: 16, paddingTop: 10 }}>
                    iPhone に入っているフォントから選びます（Windows 版の Google のフォントは、iOS では読み込めません）。Discord を再読み込みすると反映されます。メッセージの本文など、変わらない場所もあります。
                </Text>,
                <View style={{ flexDirection: "row", flexWrap: "wrap", padding: 12 }}>
                    {[{ family: "", ja: "Discord のまま", group: "" }, ...IOS_FONTS].map(font => h(Pressable, { key: font.family || "none", onPress: () => pick({ font: font.family }) },
                        <View style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, margin: 4, borderWidth: 1, borderColor: theme.font === font.family ? c.accent : c.border, backgroundColor: theme.font === font.family ? c.accent : "transparent" }}>
                            <Text style={{ color: theme.font === font.family ? "#ffffff" : c.text, fontSize: 14, fontFamily: font.family || undefined }}>{font.ja}</Text>
                        </View>))}
                </View>,
                <View style={{ ...row, borderTopWidth: 1, borderTopColor: c.border, borderBottomWidth: 0 }}>
                    {label("字の間", "文字の 100 分の 1 の単位")}
                    <StepSlider c={c} value={theme.fontSpacing} markers={[...SLIDERS.fontSpacing.markers]} onChange={v => pick({ fontSpacing: v })} />
                </View>
            )}

            {h(Section, { title: "テーマの共有コード" },
                <Text style={{ color: c.muted, fontSize: 12, paddingHorizontal: 16, paddingTop: 10 }}>
                    色・グラデーション・画像の合わせ方・フォントなどを、短い文字にして友だちと交換できます。Windows 版の Nexcord のコード（NX1.）もそのまま読めます。画像そのものは入りません。
                </Text>,
                link("自分のテーマのコードをコピー", () => {
                    const text = encodeTheme(theme);
                    props.onNotice(copyToClipboard(text) ? "テーマのコードをコピーしました。" : "コピーできませんでした。");
                }),
                <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12 }}>
                    {TextInput ? <TextInput
                        value={code}
                        onChangeText={setCode}
                        placeholder="NX1.…"
                        placeholderTextColor={c.muted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={{ flex: 1, color: c.text, fontSize: 14, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: c.border }}
                    /> : null}
                    {h(Pressable, { onPress: () => { readClipboard().then(v => v && setCode(v.trim())); }, hitSlop: 6 },
                        <Text style={{ color: c.accent, fontSize: 14, marginLeft: 10 }}>貼り付け</Text>)}
                    {h(Pressable, {
                        onPress: () => {
                            const result = readShareCode(code);
                            if (!result) return props.onNotice("テーマのコードを読めませんでした。");
                            pick(result.patch as Partial<ThemeSettings>);
                            setCode("");
                            props.onNotice(`テーマのコードを読み込みました（${result.count} 項目）。再読み込みで反映されます。`);
                        },
                        hitSlop: 6
                    }, <Text style={{ color: c.accent, fontSize: 14, fontWeight: "700", marginLeft: 12 }}>読み込む</Text>)}
                </View>
            )}

            {h(Section, { title: "iOS 版ではまだ使えないもの" },
                <Text style={{ color: c.muted, fontSize: 13, padding: 16, lineHeight: 19 }}>
                    ・角の丸み（Discord の iOS 版は角を固定の数で描くため）{"\n"}
                    ・グラデーションの形（円・回転・やわらかく混ぜる）と、ゆっくり動かすこと（Discord のグラデーションは直線だけのため）{"\n"}
                    ・画像の上にグラデーションを重ねること{"\n"}
                    ・Google のフォントと、パソコンに入っているフォント{"\n"}
                    ・画像から色を作ること{"\n"}
                    共有コードには入っているので、Windows 版とコードを行き来しても消えません。
                </Text>
            )}
        </View>
    );
}

/** 共有コードを作る（Windows 版と同じ形） */
export function encodeTheme(theme: ThemeSettings) {
    return encodeShareCode(themeShareData(theme as unknown as Record<string, unknown>, gradientColorsFor(theme)));
}

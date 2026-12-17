/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/reverseImageSearch（Vencord, GPL-3.0-or-later, by Ven, Nuckyz）の移植。
 * Windows 版は画像の右クリックのメニューに「Search Image」を足す。iOS 版は、画像の付いたメッセージを
 * 長押ししたときのメニュー（api/actionSheet.ts）に「画像で検索」を足し、Nexcord の画面で検索サイトを選ぶ。
 * サイトは React Native の Linking.openURL で Safari などに開く。
 * Windows 版の「All（すべてのサイトを開く）」は、iPhone では一度にひとつしか開けないため省いた。
 */

import { actionSheetState, addMessageAction } from "../../api/actionSheet";
import { definePlugin } from "../../api/plugins";
import { copyToClipboard } from "../../native/modules";
import { panelColors } from "../../theme";
import { addOverlayLayer } from "../../ui/overlay";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { type Engine, ENGINE_NOTES, ENGINES, faviconUrl, type ImageItem, imagesOf, searchUrl } from "./engines";

/** 診断に出す状態 */
export const reverseImageSearchState = { status: "止まっている", opened: 0, searched: 0, lastError: "" };

/** リンクを Safari などで開く。開けなければリンクをコピーして、そのことを返す */
async function openLink(url: string): Promise<string | null> {
    const Linking = getReactNative().Linking;
    try {
        if (typeof Linking?.openURL !== "function") throw new Error("Linking が見つかりません");
        await Linking.openURL(url);
        reverseImageSearchState.searched++;
        return null;
    } catch (err) {
        reverseImageSearchState.lastError = String(err);
        return copyToClipboard(url) ? "開けなかったので、検索のリンクをコピーしました。Safari に貼り付けて開いてください。" : "開けませんでした。";
    }
}

function Button(props: { label: string; onPress: () => void; primary?: boolean; }) {
    const { Pressable, Text, View } = getReactNative();
    return h(Pressable, {
        onPress: props.onPress,
        accessibilityRole: "button",
        style: ({ pressed }: { pressed: boolean; }) => ({ margin: 4, opacity: pressed ? 0.6 : 1 })
    }, <View style={{
        paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1,
        backgroundColor: props.primary ? COLORS.accent : COLORS.card, borderColor: props.primary ? COLORS.accent : COLORS.border
    }}>
        <Text style={{ color: props.primary ? "#ffffff" : COLORS.text, fontSize: 14, fontWeight: "600" }}>{props.label}</Text>
    </View>);
}

/** 検索サイトの一覧（押すとそのサイトで開く） */
function EngineList(props: { src: string; onNotice: (text: string) => void; }) {
    const { View, Text, Pressable, Image } = getReactNative();
    return (
        <View style={{ backgroundColor: COLORS.card, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, overflow: "hidden" }}>
            {ENGINES.map((engine: Engine, i: number) => {
                const icon = faviconUrl(engine);
                return h(Pressable, {
                    key: engine.name,
                    accessibilityRole: "button",
                    accessibilityLabel: `${engine.name}で検索`,
                    onPress: () => { openLink(searchUrl(engine, props.src)).then(problem => { if (problem) props.onNotice(problem); }); },
                    onLongPress: () => props.onNotice(copyToClipboard(searchUrl(engine, props.src)) ? `${engine.name}の検索のリンクをコピーしました` : "コピーできませんでした"),
                    style: ({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.6 : 1 })
                }, <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, minHeight: 52, borderBottomWidth: i === ENGINES.length - 1 ? 0 : 1, borderBottomColor: COLORS.border }}>
                    {icon && Image
                        ? h(Image, { source: { uri: icon }, style: { width: 22, height: 22, borderRadius: 5, marginRight: 12 } })
                        : <View style={{ width: 22, height: 22, borderRadius: 5, marginRight: 12, backgroundColor: COLORS.border }} />}
                    <View style={{ flex: 1 }}>
                        <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: "600" }}>{engine.name}</Text>
                        <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 1 }}>{ENGINE_NOTES[engine.name] ?? ""}</Text>
                    </View>
                    <Text style={{ color: COLORS.muted, fontSize: 22 }}>›</Text>
                </View>);
            })}
        </View>
    );
}

/** 画像を選んで、検索サイトを選ぶ画面の中身 */
function SearchPanel(props: { images: ImageItem[]; }) {
    const React = getReact();
    const { View, Text, Pressable, Image, ScrollView } = getReactNative();
    const [index, setIndex] = React.useState(0);
    const [notice, setNotice] = React.useState("");
    const image = props.images[Math.min(index, props.images.length - 1)];
    if (!image) return <Text style={{ color: COLORS.muted }}>画像がありません。</Text>;
    return (
        <View>
            {props.images.length > 1 ? (
                <View style={{ marginBottom: 12 }}>
                    <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "700", marginBottom: 8, marginLeft: 2 }}>検索する画像を選ぶ（{props.images.length} 枚）</Text>
                    {h(ScrollView, { horizontal: true, showsHorizontalScrollIndicator: false },
                        ...props.images.map((item, i) => h(Pressable, { key: item.url, onPress: () => setIndex(i), accessibilityLabel: item.name, style: { marginRight: 8 } },
                            <View style={{ borderRadius: 12, borderWidth: 2, borderColor: i === index ? COLORS.accent : COLORS.border, padding: 2 }}>
                                {Image ? h(Image, { source: { uri: item.preview }, style: { width: 68, height: 68, borderRadius: 9, backgroundColor: COLORS.card } }) : <Text style={{ color: COLORS.text, padding: 8 }}>{i + 1}</Text>}
                            </View>)))}
                </View>
            ) : null}
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12, padding: 10, borderRadius: 14, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border }}>
                {Image ? h(Image, { source: { uri: image.preview }, resizeMode: "cover", style: { width: 56, height: 56, borderRadius: 10, marginRight: 12, backgroundColor: COLORS.base } }) : null}
                <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 15, fontWeight: "600" }}>{image.name}</Text>
                    <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 12, marginTop: 2 }}>{image.url}</Text>
                </View>
            </View>
            <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "700", marginBottom: 8, marginLeft: 2 }}>検索するサイト</Text>
            <EngineList src={image.url} onNotice={setNotice} />
            {notice ? <Text style={{ color: COLORS.accent, fontSize: 13, marginTop: 10, marginLeft: 2 }}>{notice}</Text> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 10, marginHorizontal: -4 }}>
                <Button label="画像のリンクをコピー" onPress={() => setNotice(copyToClipboard(image.url) ? "画像のリンクをコピーしました" : "コピーできませんでした")} />
            </View>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 6, marginLeft: 2 }}>サイトを押すと Safari などで開きます。長押しすると、検索のリンクをコピーします。</Text>
        </View>
    );
}

let shown: ImageItem[] = [];
let visible = false;
const listeners = new Set<() => void>();
function emit() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

/** Nexcord の画面で、画像の検索を開く */
export function openImageSearch(images: ImageItem[]) {
    if (!images.length) return showToast({ title: "このメッセージには画像がありません" });
    shown = images;
    visible = true;
    reverseImageSearchState.opened++;
    emit();
}

function closeImageSearch() {
    visible = false;
    emit();
}

function SearchLayer() {
    const React = getReact();
    const { Modal, View, Text, ScrollView, Pressable } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        listeners.add(rerender);
        return () => { listeners.delete(rerender); };
    }, []);
    if (visible) Object.assign(COLORS, panelColors());
    return (
        <Modal visible={visible && shown.length > 0} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeImageSearch}>
            {shown.length ? (
                <View style={{ flex: 1, backgroundColor: COLORS.base }}>
                    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>
                        <View style={{ flex: 1 }}>
                            <Text style={{ color: COLORS.text, fontSize: 24, fontWeight: "800" }}>画像で検索</Text>
                            <Text style={{ color: COLORS.muted, fontSize: 13 }}>ReverseImageSearch</Text>
                        </View>
                        {h(Pressable, { onPress: closeImageSearch, hitSlop: 12, accessibilityRole: "button", style: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: COLORS.card } },
                            <Text style={{ color: COLORS.accent, fontSize: 15, fontWeight: "700" }}>閉じる</Text>)}
                    </View>
                    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
                        {h(SearchPanel, { key: `${reverseImageSearchState.opened}`, images: shown })}
                    </ScrollView>
                </View>
            ) : null}
        </Modal>
    );
}

/** プラグインのページ：画像のリンクを貼って検索する（長押しのメニューが見つからないときにも使える） */
function SearchByLink() {
    const React = getReact();
    const { View, Text, TextInput } = getReactNative();
    const [link, setLink] = React.useState("");
    const src = link.trim();
    const valid = /^https?:\/\/\S+$/i.test(src);
    return (
        <View style={{ padding: 16 }}>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>画像のリンクで検索</Text>
            <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 4 }}>
                画像のリンクを貼ると、検索するサイトを選べます。Discord の画像は、画像を長押しして「リンクをコピー」で取れます。
            </Text>
            {TextInput ? <TextInput
                value={link}
                onChangeText={setLink}
                placeholder="https://cdn.discordapp.com/attachments/…"
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={{ color: COLORS.text, fontSize: 14, marginTop: 10, marginBottom: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.base }}
            /> : null}
            {valid ? h(SearchPanel, { key: src, images: [{ url: src, preview: src, name: "貼り付けた画像" }] }) : null}
            {src && !valid ? <Text style={{ color: COLORS.danger, fontSize: 13 }}>https:// から始まるリンクを貼ってください。</Text> : null}
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 10 }}>
                {actionSheetState.found
                    ? `画像の付いたメッセージを長押ししたときのメニューにも「画像で検索」が出ます（${actionSheetState.method}）。`
                    : "メッセージを長押ししたときのメニューは、まだ見つかっていません。メッセージを一度長押しすると見つかることがあります。"}
            </Text>
        </View>
    );
}

let offs: (() => void)[] = [];

export default definePlugin({
    name: "ReverseImageSearch",
    description: "画像の付いたメッセージを長押ししたときのメニューに「画像で検索」を足します（Google レンズ・Bing・Yandex など）",
    note: "Windows 版は画像の右クリックのメニューに出ます。iOS 版は、画像の付いたメッセージを長押ししたときのメニューに「画像で検索」が出て、画像と検索サイトを選べます（サイトは Safari などで開きます）。画像を大きく表示した画面の長押しには出ません。Windows 版の「All（すべてのサイトを開く）」は、iPhone では一度にひとつしか開けないため省きました。",
    Page: SearchByLink,
    start() {
        try {
            offs.push(addMessageAction({
                id: "reverse-image-search",
                label: message => {
                    const count = imagesOf(message).length;
                    return count > 1 ? `画像で検索（${count} 枚）` : "画像で検索";
                },
                icon: ["MagnifyingGlassIcon", "ImageIcon", "ic_search", "ic_search_24px"],
                filter: message => imagesOf(message).length > 0,
                onPress: message => openImageSearch(imagesOf(message))
            }));
            offs.push(addOverlayLayer("ReverseImageSearch", SearchLayer));
            reverseImageSearchState.status = "動いている";
        } catch (err) {
            reverseImageSearchState.status = `始められませんでした（${String(err)}）`;
        }
    },
    stop() {
        for (const off of offs.splice(0)) {
            try { off(); } catch { }
        }
        offs = [];
        visible = false;
        shown = [];
        reverseImageSearchState.status = "止まっている";
    }
});

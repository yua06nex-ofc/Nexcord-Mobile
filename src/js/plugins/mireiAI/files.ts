/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Mirei が作るかんたんなファイル（文字だけのファイル）。
// Mirei は ```file:名前.拡張子 … ``` の形で中身を書き、ここで取り出して「保存・共有」できるようにする。
// 画像・音声・動画・PDF・Office のファイルは作らない（画像の生成もしない）。

import { toBase64, utf8Bytes } from "../../theme/extras";

export interface MireiFile { name: string; content: string; }

/** 作ってよいファイルの種類（文字だけのもの。画像になる SVG は入れない） */
export const FILE_TYPES = [
    "txt", "md", "csv", "tsv", "json", "jsonc", "yaml", "yml", "toml", "ini", "cfg", "env.example", "xml", "html", "htm", "css",
    "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rb", "php", "java", "kt", "swift", "c", "h", "cpp", "hpp", "cs", "go", "rs",
    "lua", "sql", "sh", "bash", "zsh", "ps1", "bat", "log", "srt", "vtt", "ics", "vcf", "tex", "rst", "gitignore"
] as const;

export const MAX_FILE_CHARS = 200_000;
export const MAX_FILES = 5;

/** システムプロンプトに足す、画像とファイルの決まり */
export const FILE_RULES = `# 5. 画像とファイル
- ユーザーが画像を添付したときは、画像に写っているものをよく見て答えます。読めない・見えない部分は推測で埋めず、そう伝えます。
- 画像を作る（描く・生成する）ことはできません。頼まれたら、できないことをやさしく伝え、代わりにできること（文章での説明など）を提案します。
- ファイルを作ってほしいと頼まれたときは、文字だけでできるかんたんなファイル（テキスト・Markdown・CSV・JSON・HTML・プログラムなど）だけを作ります。
  次の形で書きます（1 回の返事で ${MAX_FILES} 個まで）。説明は形の外に短く書きます。
\`\`\`file:ファイル名.拡張子
（ファイルの中身）
\`\`\`
- 画像・音声・動画・PDF・Word・Excel・PowerPoint・zip などのファイルは作れません。頼まれたら、代わりに作れる形（CSV や Markdown など）を提案します。`;

/** ファイル名を確かめる（使えない文字を除き、種類が許されたものだけ） */
export function safeFileName(raw: string): string | null {
    const name = raw.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "").slice(-80);
    if (!name) return null;
    const lower = name.toLowerCase();
    const ok = FILE_TYPES.some(type => lower === type || lower.endsWith("." + type));
    return ok ? name : null;
}

const BLOCK = /```file:([^\n`]{1,120})\n([\s\S]*?)\n?```/g;

/** 返事からファイルを取り出す。取り出した場所は「📄 名前」に置き換える */
export function extractFiles(text: string): { text: string; files: MireiFile[]; } {
    const files: MireiFile[] = [];
    const rest = text.replace(BLOCK, (whole, rawName: string, content: string) => {
        const name = safeFileName(rawName);
        if (!name || files.length >= MAX_FILES || content.length > MAX_FILE_CHARS) return whole;
        // 同じ名前は後ろに番号を付ける
        let unique = name;
        for (let n = 2; files.some(f => f.name === unique); n++) unique = name.replace(/(\.[^.]+)?$/, ext => `-${n}${ext}`);
        files.push({ name: unique, content });
        return `📄 ${unique}`;
    });
    return { text: rest.replace(/\n{3,}/g, "\n\n").trim(), files };
}

/** ファイルの中身を、共有シートに渡す base64 にする（UTF-8） */
export function fileBase64(file: MireiFile) {
    return toBase64(utf8Bytes(file.content));
}

export function fileSize(file: MireiFile) {
    const bytes = utf8Bytes(file.content).length;
    return bytes < 1024 ? `${bytes} バイト` : `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
}

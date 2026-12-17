/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Mach-O を読んで、LC_LOAD_DYLIB を足す（insert_dylib と同じこと）。
// 対象は arm64 の 64 ビット Mach-O。FAT の場合は 64 ビットの各スライスに足す。

const MH_MAGIC_64 = 0xfeedfacf;
const FAT_MAGIC = 0xcafebabe;
const FAT_MAGIC_64 = 0xcafebabf;
const LC_SEGMENT_64 = 0x19;
const LC_LOAD_DYLIB = 0xc;
const LC_LOAD_WEAK_DYLIB = 0x80000018;
const LC_REEXPORT_DYLIB = 0x8000001f;
const LC_LAZY_LOAD_DYLIB = 0x20;
const LC_ENCRYPTION_INFO_64 = 0x2c;
const HEADER_SIZE_64 = 32;

export interface SliceInfo {
    offset: number;
    dylibs: string[];
    encrypted: boolean;
    /** ロードコマンドの後ろに空いているバイト数 */
    freeSpace: number;
}

function sliceOffsets(buf: Buffer): number[] {
    const magicBE = buf.readUInt32BE(0);
    if (magicBE === FAT_MAGIC || magicBE === FAT_MAGIC_64) {
        const count = buf.readUInt32BE(4);
        const offsets: number[] = [];
        for (let i = 0; i < count; i++) {
            const entry = magicBE === FAT_MAGIC ? 8 + i * 20 : 8 + i * 32;
            const offset = magicBE === FAT_MAGIC ? buf.readUInt32BE(entry + 8) : Number(buf.readBigUInt64BE(entry + 8));
            if (buf.readUInt32LE(offset) === MH_MAGIC_64) offsets.push(offset);
        }
        return offsets;
    }
    if (buf.readUInt32LE(0) === MH_MAGIC_64) return [0];
    throw new Error("64 ビットの Mach-O ではありません");
}

function readCString(buf: Buffer, start: number, end: number) {
    let stop = start;
    while (stop < end && buf[stop] !== 0) stop++;
    return buf.toString("utf8", start, stop);
}

function inspectSlice(buf: Buffer, base: number): SliceInfo {
    const ncmds = buf.readUInt32LE(base + 16);
    const sizeofcmds = buf.readUInt32LE(base + 20);
    const dylibs: string[] = [];
    let encrypted = false;
    let firstData = Infinity;

    let p = base + HEADER_SIZE_64;
    for (let i = 0; i < ncmds; i++) {
        const cmd = buf.readUInt32LE(p);
        const cmdsize = buf.readUInt32LE(p + 4);
        if (cmdsize < 8) throw new Error("壊れたロードコマンドがあります");

        if (cmd === LC_LOAD_DYLIB || cmd === LC_LOAD_WEAK_DYLIB || cmd === LC_REEXPORT_DYLIB || cmd === LC_LAZY_LOAD_DYLIB) {
            dylibs.push(readCString(buf, p + buf.readUInt32LE(p + 8), p + cmdsize));
        } else if (cmd === LC_ENCRYPTION_INFO_64) {
            if (buf.readUInt32LE(p + 16) !== 0) encrypted = true;
        } else if (cmd === LC_SEGMENT_64) {
            const fileoff = Number(buf.readBigUInt64LE(p + 40));
            const filesize = Number(buf.readBigUInt64LE(p + 48));
            const nsects = buf.readUInt32LE(p + 64);
            for (let s = 0; s < nsects; s++) {
                const sect = p + 72 + s * 80;
                const offset = buf.readUInt32LE(sect + 48);
                const size = Number(buf.readBigUInt64LE(sect + 40));
                // ゼロ埋め（__bss など）のセクションはファイル上にないので数えない
                if (offset > 0 && size > 0) firstData = Math.min(firstData, offset);
            }
            if (nsects === 0 && filesize > 0 && fileoff > 0) firstData = Math.min(firstData, fileoff);
        }
        p += cmdsize;
    }

    const end = HEADER_SIZE_64 + sizeofcmds;
    return { offset: base, dylibs, encrypted, freeSpace: (firstData === Infinity ? end : firstData) - end };
}

export function inspectMachO(buf: Buffer): SliceInfo[] {
    return sliceOffsets(buf).map(offset => inspectSlice(buf, offset));
}

/** LC_LOAD_DYLIB を足した新しいバッファを返す。すでにあれば何もしない */
export function insertDylib(input: Buffer, path: string): Buffer {
    const buf = Buffer.from(input);
    for (const slice of inspectMachO(buf)) {
        if (slice.encrypted) throw new Error("実行ファイルが暗号化されたままです（復号済みの IPA が必要です）");
        if (slice.dylibs.includes(path)) continue;

        const name = Buffer.from(path + "\0", "utf8");
        const cmdsize = Math.ceil((24 + name.length) / 8) * 8;
        if (slice.freeSpace < cmdsize) throw new Error(`ロードコマンドを足す空きがありません（必要 ${cmdsize}、空き ${slice.freeSpace}）`);

        const base = slice.offset;
        const ncmds = buf.readUInt32LE(base + 16);
        const sizeofcmds = buf.readUInt32LE(base + 20);
        const at = base + HEADER_SIZE_64 + sizeofcmds;

        buf.fill(0, at, at + cmdsize);
        buf.writeUInt32LE(LC_LOAD_DYLIB, at);
        buf.writeUInt32LE(cmdsize, at + 4);
        buf.writeUInt32LE(24, at + 8); // name の位置
        buf.writeUInt32LE(2, at + 12); // timestamp
        buf.writeUInt32LE(0x10000, at + 16); // current_version 1.0.0
        buf.writeUInt32LE(0x10000, at + 20); // compatibility_version 1.0.0
        name.copy(buf, at + 24);

        buf.writeUInt32LE(ncmds + 1, base + 16);
        buf.writeUInt32LE(sizeofcmds + cmdsize, base + 20);
    }
    return buf;
}

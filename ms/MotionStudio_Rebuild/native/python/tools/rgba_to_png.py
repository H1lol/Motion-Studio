#!/usr/bin/env python3
"""Convert raw RGBA8 pixels to a PNG file (standard library only).

Usage:
    python3 rgba_to_png.py IN.rgba WIDTH HEIGHT OUT.png

The native UI preview tool (ms_ui_preview) writes raw RGBA frames; this turns
them into PNGs for inspection.
"""
import struct
import sys
import zlib


def write_png(path, width, height, rgba):
    stride = width * 4
    rows = b"".join(b"\x00" + rgba[y * stride:(y + 1) * stride] for y in range(height))

    def chunk(tag, payload):
        return (
            struct.pack(">I", len(payload))
            + tag
            + payload
            + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


def main():
    if len(sys.argv) != 5:
        raise SystemExit(__doc__)
    src, width, height, dst = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
    with open(src, "rb") as f:
        data = f.read()
    if len(data) < width * height * 4:
        raise SystemExit(f"input too short: {len(data)} < {width * height * 4}")
    write_png(dst, width, height, data[: width * height * 4])
    print(f"wrote {dst} ({width}x{height})")


if __name__ == "__main__":
    main()

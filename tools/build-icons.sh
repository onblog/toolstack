#!/usr/bin/env bash
#
# 重新生成工具栈（Toolstack）的站点图标。
#
# 两个源文件：
#   public/icon.svg      —— 完整双色字标「工 / T」，用于 48px 以上、apple-touch 与 manifest
#   tools/icon-small.svg —— 16/32 帧专用简化版（单白色 T）。双字形在这个像素密度下会糊，
#                           所以小帧不做整体缩放，而是换一个笔画更粗的源。
#
# 依赖：librsvg（brew install librsvg）+ ImageMagick 7（brew install imagemagick）
set -euo pipefail
cd "$(dirname "$0")/.."

FULL="public/icon.svg"
SMALL="tools/icon-small.svg"
ICO="public/favicon.ico"

command -v rsvg-convert >/dev/null || { echo "缺少 rsvg-convert：brew install librsvg" >&2; exit 1; }
command -v magick >/dev/null || { echo "缺少 ImageMagick 7：brew install imagemagick" >&2; exit 1; }
[ -f "$FULL" ] || { echo "找不到图标源文件：$FULL" >&2; exit 1; }
[ -f "$SMALL" ] || { echo "找不到小尺寸源文件：$SMALL" >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

render() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; }

# ICO：16/32 用简化版，48 以上用完整双色字标
frames=()
render "$SMALL" 16 "$tmp/f16.png"; frames+=("$tmp/f16.png")
render "$SMALL" 32 "$tmp/f32.png"; frames+=("$tmp/f32.png")
for size in 48 64 128 256; do
  render "$FULL" "$size" "$tmp/f$size.png"
  frames+=("$tmp/f$size.png")
done
# ICO 帧一律用 PNG 数据：ImageMagick 的 ICO 写出器会把 256 帧存成 BMP，
# 光一帧就 262KB；PNG 帧是 Vista 起的标准写法，现代浏览器全支持。
python3 - "$ICO" "${frames[@]}" <<'PY'
import struct
import sys

out, *frames = sys.argv[1:]
entries, blobs, offset = [], [], 6 + 16 * len(frames)
for path in frames:
    data = open(path, 'rb').read()
    # PNG IHDR: 8-byte signature + 4-byte length + 4-byte type, then width/height (big-endian)
    width, height = struct.unpack('>II', data[16:24])
    entries.append(struct.pack('<BBBBHHII',
                               0 if width >= 256 else width,
                               0 if height >= 256 else height,
                               0, 0, 1, 32, len(data), offset))
    blobs.append(data)
    offset += len(data)

with open(out, 'wb') as fh:
    fh.write(struct.pack('<HHH', 0, 1, len(frames)))
    for entry in entries:
        fh.write(entry)
    for blob in blobs:
        fh.write(blob)
PY

# apple-touch-icon 与 manifest 用的两档 PNG
render "$FULL" 180 public/apple-touch-icon.png
render "$FULL" 192 public/icon-192.png
render "$FULL" 512 public/icon-512.png

echo "已生成："
magick identify "$ICO" | awk '{printf "  %-24s %s\n", $1, $3}'
magick identify public/apple-touch-icon.png public/icon-192.png public/icon-512.png |
  awk '{printf "  %-24s %s\n", $1, $3}'

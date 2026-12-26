import io
import json
import os
import sys
import zipfile
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
META = os.path.join(ROOT, "test", "e2e-export", "last-export.json")
MAX_BYTES = 500000


def verify(meta_path=META):
    with open(meta_path, encoding="utf-8") as f:
        meta = json.load(f)
    export_dir = meta["exportDir"]
    zip_path = meta["zipPath"]
    sticker_files = meta["stickerFiles"]
    problems = []
    print(f"export dir: {export_dir}")
    print(f"stickers: {len(sticker_files)}")
    rows = []
    for fn in sticker_files:
        p = os.path.join(export_dir, fn)
        raw = open(p, "rb").read()
        ext = os.path.splitext(fn)[1].lower()
        info = {"file": fn, "bytes": len(raw), "kb": round(len(raw) / 1024, 1)}
        if len(raw) > MAX_BYTES:
            problems.append(f"{fn}: {len(raw)} bytes > {MAX_BYTES}")
        try:
            im = Image.open(io.BytesIO(raw))
        except Exception as exc:
            problems.append(f"{fn}: PIL cannot open: {exc}")
            continue
        info["format"] = im.format
        info["size"] = im.size
        if im.size != (240, 240):
            problems.append(f"{fn}: size {im.size} != (240, 240)")
        if ext == ".gif":
            if im.format != "GIF":
                problems.append(f"{fn}: expected GIF, got {im.format}")
            if not getattr(im, "is_animated", False):
                problems.append(f"{fn}: GIF not animated")
            n = getattr(im, "n_frames", 1)
            info["frames"] = n
            if n > 24 or n < 2:
                problems.append(f"{fn}: frames {n} not in 2..24")
            duration = 0
            has_alpha_zero = False
            for i in range(n):
                im.seek(i)
                duration += im.info.get("duration", 0) or 0
                rgba = im.convert("RGBA")
                if rgba.getchannel("A").getextrema()[0] == 0:
                    has_alpha_zero = True
            info["duration_ms"] = duration
            info["loop"] = im.info.get("loop")
            info["transparent"] = has_alpha_zero
            if duration > 3050:
                problems.append(f"{fn}: duration {duration}ms > 3000ms")
            if im.info.get("loop") != 0:
                problems.append(f"{fn}: loop={im.info.get('loop')} not infinite (0)")
        elif ext == ".png":
            if im.format != "PNG":
                problems.append(f"{fn}: expected PNG, got {im.format}")
            rgba = im.convert("RGBA")
            info["transparent"] = rgba.getchannel("A").getextrema()[0] == 0
        else:
            problems.append(f"{fn}: unexpected extension {ext}")
        rows.append(info)

    # Zip validation
    with zipfile.ZipFile(zip_path) as zf:
        bad = zf.testzip()
        if bad:
            problems.append(f"zip corrupt entry: {bad}")
        names = zf.namelist()
        for fn in sticker_files:
            if fn not in names:
                problems.append(f"zip missing {fn}")
            else:
                disk = open(os.path.join(export_dir, fn), "rb").read()
                if zf.read(fn) != disk:
                    problems.append(f"zip entry {fn} differs from disk")
        for extra in ("使用说明.txt", "表情清单.csv"):
            if extra not in names:
                problems.append(f"zip missing {extra}")
        readme = zf.read("使用说明.txt").decode("utf-8-sig")
        csv_text = zf.read("表情清单.csv").decode("utf-8-sig")
        if "500 KB" not in readme or "240" not in readme:
            problems.append("readme missing key specs")
        if len([l for l in csv_text.splitlines() if l.strip()]) != len(sticker_files) + 1:
            problems.append("csv row count mismatch")
        info_zip = {"entries": len(names), "size": os.path.getsize(zip_path)}
    for row in rows:
        print(row)
    print("zip:", info_zip)
    print("README head:", readme.splitlines()[0])
    if problems:
        print("PROBLEMS:")
        for p in problems:
            print(" -", p)
        return 1
    print("EXPORT VALIDATION OK")
    return 0


if __name__ == "__main__":
    sys.exit(verify(sys.argv[1] if len(sys.argv) > 1 else META))

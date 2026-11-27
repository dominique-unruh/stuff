#!/usr/bin/env python3
"""Generate random item inputs (as JSON, which is valid YAML) for the old-code harness.
Usage: gen.py <outdir> <count> <seed>"""
import json, random, sys, os

out, count, seed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
rnd = random.Random(seed)
os.makedirs(out, exist_ok=True)

ATOMS = [
    "a", "box", "Kiste", "ünïcødé", "😀", "日本語", " ", "  ", "\n", "\n\n", "\t", "\r", "\r\n",
    ":", ": ", " #", "#", "'", '"', "\\", "-", "- ", "? ", "?", ",", "[", "]", "{", "}", "&", "*", "!", "|", ">",
    "%", "@", "`", "---", "...", "yes", "no", "null", "~", "true", "on", "Off", "123", "0123", "1.5", "0x1F",
    "1e5", "2024-01-01", "<b>bold</b>", "<a href=\"https://x.y/z?a=b&c=d\">link</a>", "<p>", "</p>",
    " ", "\u0085", " ", " ", "﻿", "é", "​",
    "word", "longerwordwithoutspaces" * 3, "https://example.com/some/path?query=1",
]

def rstr(maxlen):
    n = rnd.randint(0, maxlen)
    s = "".join(rnd.choice(ATOMS) if rnd.random() < 0.5 else rnd.choice(["word ", "other ", "x", " "]) for _ in range(n))
    return s

def rid():
    return rnd.choice([rnd.randint(1, 2**31 - 1), rnd.randint(1, 99), 1])

FORMATS = ["QR_CODE", "EAN_13", "EAN_8", "UPC_A", "CODE_128", "DATA_MATRIX", "UNKNOWN"]

for i in range(count):
    d = {"id": rid(), "name": rstr(rnd.choice([3, 10, 40])), "lastmodified": rnd.randint(0, 2**33)}
    if rnd.random() < 0.6:
        d["description"] = rstr(rnd.choice([5, 30, 120]))
        if d["description"] == "":
            del d["description"]
    if rnd.random() < 0.5:
        d["photos"] = [rnd.choice(["localstuff:%d/photo-20240101_120000_%d.jpg" % (d["id"], rnd.randint(1, 99)),
                                   "https://example.com/" + rnd.choice(["a", "b/c", "x?y=z&w=1", "%C3%BC", "long" * 30]),
                                   "data:image/png;base64,iVBORw0KGgo="])
                       for _ in range(rnd.randint(1, 4))]
    if rnd.random() < 0.5:
        d["codes"] = ["%s:%s" % (rnd.choice(FORMATS), rstr(rnd.choice([2, 8, 30])).replace("\n", " ").replace("\r", " ").replace("\u0085", " ").replace(" ", " ").replace(" ", " "))
                      for _ in range(rnd.randint(1, 3))]
    if rnd.random() < 0.5:
        d["location"] = rid()
    if rnd.random() < 0.4:
        d["prevlocation"] = rid()
    with open(os.path.join(out, "r%05d.in" % i), "w", encoding="utf-8") as f:
        s = json.dumps(d, ensure_ascii=False)
        for ch in "\u0085  ﻿":
            s = s.replace(ch, "\\u%04x" % ord(ch))
        f.write(s)

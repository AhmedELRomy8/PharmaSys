"""Rebuild the attributed offline package index from the pinned eg-drugs CSV."""

import csv
import gzip
import io
import json
from pathlib import Path
from urllib.request import urlopen

REVISION = "64660b26950a13289d43107a42e4b075bbb73be5"
URL = f"https://raw.githubusercontent.com/mahmoudfalous/eg-drugs/{REVISION}/data/eg_drugs.csv"


def main():
    index, ambiguous = {}, set()
    products = []
    with urlopen(URL, timeout=60) as response:
        for row in csv.DictReader(io.TextIOWrapper(response, encoding="utf-8-sig")):
            code = row["barcode"].strip()
            products.append((row["id"], code, *(row[k].strip() for k in ("name", "arabic", "company", "active"))))
            if (
                row["barcode_valid"] != "1"
                or not code.isascii()
                or not code.isdigit()
                or len(code) not in (8, 12, 13, 14)
            ):
                continue
            key = code.zfill(14)
            if sum(int(n) * (3 if i % 2 == 0 else 1) for i, n in enumerate(key)) % 10:
                continue
            pack = [row[k].strip() for k in ("name", "arabic", "company")]
            if not pack[0] or len(pack[0]) > 180 or len(pack[2]) > 120:
                continue
            if key in index and index[key] != pack:
                ambiguous.add(key)
            index[key] = pack
    for key in ambiguous:
        del index[key]
    dest = Path(__file__).parent / "app/data/packs.json.gz"
    dest.parent.mkdir(exist_ok=True)
    dest.write_bytes(
        gzip.compress(json.dumps(index, ensure_ascii=False, sort_keys=True).encode(), mtime=0)
    )
    print(f"{len(index)} distinct, unambiguous package barcodes")
    inventory = []
    seen = set()
    for source_id, code, name, arabic, company, ingredient in products:
        barcode = code if index.get(code.zfill(14)) == [name, arabic, company] else f"PS-EG-{source_id}"
        if not name or barcode in seen:
            continue
        seen.add(barcode)
        inventory.append([barcode, name, arabic, company, ingredient])
    dest.with_name("inventory.json.gz").write_bytes(gzip.compress(
        json.dumps(inventory, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0
    ))
    print(f"{len(inventory)} inventory products")


if __name__ == "__main__":
    main()

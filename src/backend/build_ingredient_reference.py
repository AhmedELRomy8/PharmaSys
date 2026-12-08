"""Build the offline reference without importing prices or dispensing advice."""
import csv
import hashlib
import io
from pathlib import Path
import sqlite3
import sys
from urllib.request import urlopen

from app.services.composition import composition_key

REV = "7d76aa2ac3474684f142aefa52452e1963eb0cc6"
URL = f"https://raw.githubusercontent.com/karem505/egyptian-drug-database/{REV}/data/egyptian-drugs.csv"
SHA = "43f91aaf53537222dcdcf538c41e125c4e5d65570a77c4e044e38f1ce107f030"
OUTPUT = Path(__file__).parent / "app/data/ingredient-reference.sqlite"


def main():
    if len(sys.argv) > 1:
        raw = Path(sys.argv[1]).read_bytes()
    else:
        with urlopen(URL, timeout=60) as response:
            raw = response.read()
    if hashlib.sha256(raw).hexdigest() != SHA:
        raise ValueError("Unexpected input revision")
    fields = ("commercial_name_en", "commercial_name_ar", "scientific_name", "manufacturer", "route")
    records = {tuple(row[field].strip() for field in fields) for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))}
    target = OUTPUT.with_suffix(".building")
    target.unlink(missing_ok=True)
    db = sqlite3.connect(target)
    try:
        with db:
            db.execute("CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, arabic TEXT, ingredient TEXT, company TEXT, route TEXT, composition TEXT)")
            db.executemany("INSERT INTO products(name,arabic,ingredient,company,route,composition) VALUES(?,?,?,?,?,?)",
                           ((*r, composition_key(r[2])) for r in sorted(records) if r[0] and composition_key(r[2])))
            db.execute("CREATE INDEX by_composition ON products(composition)")
            print(db.execute("SELECT count(*), count(distinct composition), count(distinct nullif(company,'')) FROM products").fetchone())
    finally:
        db.close()
    target.replace(OUTPUT)


if __name__ == "__main__":
    main()

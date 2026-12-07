"""Issue offline PharmaSys vouchers and redeem each for one Windows device."""
import argparse
import base64
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import subprocess
import uuid
from datetime import datetime, timezone

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

PUBLIC = Path(__file__).resolve().parents[2] / "src/frontend/desktop/setup/publisher.xml"
DEFAULT_STORE = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "PharmaSys Publisher"


def dpapi(raw, decrypt=False):
    action = "Unprotect" if decrypt else "Protect"
    command = (
        "Add-Type -AssemblyName System.Security; $ErrorActionPreference='Stop';"
        "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());"
        f"$out=[Security.Cryptography.ProtectedData]::{action}($b,$null,'CurrentUser');"
        "[Console]::Write([Convert]::ToBase64String($out))"
    )
    result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command],
                            input=base64.b64encode(raw), capture_output=True, check=True)
    return base64.b64decode(result.stdout)


def b64(raw):
    return base64.b64encode(raw).decode("ascii")


def init(store, public):
    if (store / "private.dpapi").exists() or public.exists():
        raise ValueError("A key already exists. Choose an empty issuer store and a new public output.")
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    raw = key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption())
    numbers = key.public_key().public_numbers()
    def integer(n):
        return b64(n.to_bytes((n.bit_length()+7)//8, "big"))
    public.parent.mkdir(parents=True, exist_ok=True)
    with (store / "private.dpapi").open("xb") as output:
        output.write(dpapi(raw))
    with public.open("x", encoding="ascii") as output:
        output.write(f"<RSAKeyValue><Modulus>{integer(numbers.n)}</Modulus><Exponent>{integer(numbers.e)}</Exponent></RSAKeyValue>\n")
    print("Created a public verification key and a Windows user-protected signing key.")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--store", type=Path, default=DEFAULT_STORE)
    commands = cli.add_subparsers(dest="action", required=True)
    setup = commands.add_parser("init")
    setup.add_argument("--public", type=Path, default=PUBLIC)
    create = commands.add_parser("voucher")
    create.add_argument("customer")
    redeem = commands.add_parser("redeem")
    redeem.add_argument("voucher")
    redeem.add_argument("device")
    redeem.add_argument("output", type=Path)
    args = cli.parse_args()
    args.store.mkdir(parents=True, exist_ok=True)
    if args.action == "init":
        return init(args.store, args.public)
    if not (args.store / "private.dpapi").is_file():
        raise ValueError("Select the issuer store used to build this installer.")
    with contextlib.closing(sqlite3.connect(args.store / "vouchers.db", timeout=10)) as db:
        db.execute("CREATE TABLE IF NOT EXISTS vouchers (digest TEXT PRIMARY KEY, customer TEXT NOT NULL, device TEXT, license TEXT)")
        if args.action == "voucher":
            name = args.customer.strip()
            if not 1 <= len(name) <= 120:
                raise ValueError("Enter a customer name of 1 to 120 characters.")
            code = secrets.token_hex(16).upper()
            db.execute("INSERT INTO vouchers(digest, customer) VALUES (?,?)",
                       (hashlib.sha256(code.encode()).hexdigest(), name))
            db.commit()
            print(code)
            return
        device = args.device.strip().upper()
        if not re.fullmatch(r"[0-9A-F]{64}", device):
            raise ValueError("Paste the full device code shown by setup.")
        digest = hashlib.sha256(args.voucher.strip().upper().encode()).hexdigest()
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT customer,device,license FROM vouchers WHERE digest=?", (digest,)).fetchone()
        if not row or (row[1] and row[1] != device):
            raise ValueError("Unknown voucher or voucher already redeemed on another device.")
        license_text = row[2]
        if not license_text:
            key = serialization.load_der_private_key(dpapi((args.store/"private.dpapi").read_bytes(), True), password=None)
            payload = json.dumps(dict(product="PharmaSys-Desktop-v1", device=device, customer=row[0],
                                      id=str(uuid.uuid4()), issued=datetime.now(timezone.utc).isoformat()),
                                 ensure_ascii=False, separators=(",", ":")).encode("utf8")
            signature = key.sign(payload, padding.PKCS1v15(), hashes.SHA256())
            license_text = json.dumps({"payload": b64(payload), "signature": b64(signature)})
            db.execute("UPDATE vouchers SET device=?,license=? WHERE digest=?", (device,license_text,digest))
        db.commit()
        if args.output.exists() and args.output.read_text(encoding="utf8") != license_text:
            raise ValueError("Choose a new filename. The issued license can be exported again.")
        args.output.write_text(license_text, encoding="utf8")
        print("License saved:", args.output)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, sqlite3.Error) as exc:
        raise SystemExit(str(exc))

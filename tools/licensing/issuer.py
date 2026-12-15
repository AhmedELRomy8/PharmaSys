"""Sign offline PharmaSys licenses directly or through a single-device voucher."""

import argparse
import base64
import contextlib
import hashlib
import json
import os
import re
import secrets
import sqlite3
import subprocess
import sys
import uuid
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

HERE = Path(__file__).resolve().parent
DESKTOP = HERE if getattr(sys, "frozen", False) else HERE.parents[1] / "src/frontend/desktop"
PUBLIC = DESKTOP / "setup/publisher.xml"
DEFAULT_STORE = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "PharmaSys Publisher"
PRODUCT = "PharmaSys-Desktop-v1"


def dpapi(raw, decrypt=False):
    action = "Unprotect" if decrypt else "Protect"
    command = (
        "Add-Type -AssemblyName System.Security; $ErrorActionPreference='Stop';"
        "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());"
        f"$out=[Security.Cryptography.ProtectedData]::{action}($b,$null,'CurrentUser');"
        "[Console]::Write([Convert]::ToBase64String($out))"
    )
    shell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    result = subprocess.run(
        [shell, "-NoProfile", "-NonInteractive", "-Command", command],
        input=base64.b64encode(raw),
        capture_output=True,
        check=True,
        creationflags=subprocess.CREATE_NO_WINDOW,
        timeout=20,
    )
    return base64.b64decode(result.stdout)


def b64(raw):
    return base64.b64encode(raw).decode("ascii")


def init(store, public):
    if (store / "private.dpapi").exists() or public.exists():
        raise ValueError("A key already exists. Choose an empty issuer store and a new public output.")
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    raw = key.private_bytes(
        serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    numbers = key.public_key().public_numbers()

    def integer(n):
        return b64(n.to_bytes((n.bit_length() + 7) // 8, "big"))

    public.parent.mkdir(parents=True, exist_ok=True)
    with (store / "private.dpapi").open("xb") as output:
        output.write(dpapi(raw))
    with public.open("x", encoding="ascii") as output:
        output.write(
            f"<RSAKeyValue><Modulus>{integer(numbers.n)}</Modulus><Exponent>{integer(numbers.e)}</Exponent></RSAKeyValue>\n"
        )
    print("Created a public verification key and a Windows user-protected signing key.")


def normalize_device(value):
    device = "".join(value.split()).upper()
    if not re.fullmatch(r"[0-9A-F]{64}", device):
        raise ValueError("Paste the full device code shown by setup.")
    return device


@contextlib.contextmanager
def ledger(store):
    if not (store / "private.dpapi").is_file():
        raise FileNotFoundError("Select the issuer store used to build this installer.")
    with contextlib.closing(sqlite3.connect(store / "vouchers.db", timeout=10)) as db, db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS vouchers (digest TEXT PRIMARY KEY, customer TEXT NOT NULL, device TEXT, license TEXT)"
        )
        db.execute("BEGIN IMMEDIATE")
        yield db


def redeem_grant(db, store, digest, device):
    row = db.execute("SELECT customer,device,license FROM vouchers WHERE digest=?", (digest,)).fetchone()
    if not row or (row[1] and row[1] != device):
        raise ValueError("Unknown voucher or voucher already redeemed on another device.")
    if row[2]:
        return row[2]
    key = serialization.load_der_private_key(
        dpapi((store / "private.dpapi").read_bytes(), True), password=None
    )
    payload = json.dumps(
        {
            "product": PRODUCT,
            "device": device,
            "customer": row[0],
            "id": str(uuid.uuid4()),
            "issued": datetime.now(UTC).isoformat(),
        },
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf8")
    signature = key.sign(payload, padding.PKCS1v15(), hashes.SHA256())
    license_text = json.dumps({"payload": b64(payload), "signature": b64(signature)})
    db.execute("UPDATE vouchers SET device=?,license=? WHERE digest=?", (device, license_text, digest))
    return license_text


def verify_license(license_text, device, public):
    xml = ET.parse(public)

    def number(tag):
        return int.from_bytes(base64.b64decode(xml.findtext(tag), validate=True), "big")

    key = rsa.RSAPublicNumbers(number("Exponent"), number("Modulus")).public_key()
    signed = json.loads(license_text)
    payload = base64.b64decode(signed["payload"], validate=True)
    signature = base64.b64decode(signed["signature"], validate=True)
    key.verify(signature, payload, padding.PKCS1v15(), hashes.SHA256())
    grant = json.loads(payload)
    if grant["product"] != PRODUCT or grant["device"] != device:
        raise InvalidSignature("Unexpected device or product.")


def export_license(output, license_text):
    contents = license_text.encode("utf8")
    try:
        target = output.open("xb")
    except FileExistsError:
        if output.read_bytes() != contents:
            raise FileExistsError("Choose a new filename. The issued license can be exported again.")
        return
    try:
        with target:
            target.write(contents)
    except OSError:
        output.unlink(missing_ok=True)
        raise


def issue_direct(device, folder, *, store=DEFAULT_STORE, public=PUBLIC):
    device = normalize_device(device)
    # Voucher digests are hex. A separate namespace keeps direct re-exports
    # idempotent without consuming any of the publisher's outstanding vouchers.
    digest = "direct:" + device
    with ledger(store) as db:
        db.execute(
            "INSERT OR IGNORE INTO vouchers(digest, customer) VALUES (?,?)", (digest, "Device-" + device[:12])
        )
        license_text = redeem_grant(db, store, digest, device)
        verify_license(license_text, device, public)
    output = folder / ("activation-" + device[:12]) / "PharmaSys.pharmalic"
    output.parent.mkdir(parents=True, exist_ok=True)
    export_license(output, license_text)
    return output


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
    if args.action == "voucher":
        with ledger(args.store) as db:
            name = args.customer.strip()
            if not 1 <= len(name) <= 120:
                raise ValueError("Enter a customer name of 1 to 120 characters.")
            code = secrets.token_hex(16).upper()
            db.execute(
                "INSERT INTO vouchers(digest, customer) VALUES (?,?)",
                (hashlib.sha256(code.encode()).hexdigest(), name),
            )
        print(code)
        return
    device = normalize_device(args.device)
    digest = hashlib.sha256(args.voucher.strip().upper().encode()).hexdigest()
    with ledger(args.store) as db:
        license_text = redeem_grant(db, args.store, digest, device)
    export_license(args.output, license_text)
    print("License saved:", args.output)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, sqlite3.Error, subprocess.SubprocessError) as exc:
        raise SystemExit(str(exc))

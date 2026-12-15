"""Exercise direct issuance with the disposable store and helper from test-installer.ps1."""

import os
import subprocess
import sys
import tempfile
from pathlib import Path
from unittest import TestCase

import issuer
from cryptography.exceptions import InvalidSignature


def check(store, helper):
    public = store / "public.xml"
    device = subprocess.check_output([helper, "device"], text=True).strip()
    other = ("0" if device[0] != "0" else "1") + device[1:]
    checks = TestCase()

    with tempfile.TemporaryDirectory(prefix="PharmaSys issuer QA ") as temporary:
        folder = Path(temporary) / "ملفات التفعيل"

        def issue(code):
            return issuer.issue_direct(code, folder, store=store, public=public)

        def setup(license_file):
            return subprocess.run(
                [helper, "silent", license_file.parent, folder / "workstation.json", folder],
                env={**os.environ, "PHARMASYS_OFFLINE_FOLDER": str(folder)},
                capture_output=True,
                check=False,
            ).returncode

        for malformed in ("", device[:-1], device + "A", "G" * 64):
            checks.assertRaises(ValueError, issue, malformed)
        checks.assertRaises(FileNotFoundError, issuer.issue_direct, device, folder, store=folder)
        # The real installer's public key must reject a grant from the QA store.
        checks.assertRaises(InvalidSignature, issuer.issue_direct, device, folder, store=store)
        checks.assertFalse(folder.exists())
        with issuer.ledger(store) as db:
            checks.assertEqual(
                db.execute("SELECT COUNT(*) FROM vouchers WHERE digest LIKE 'direct:%'").fetchone()[0], 0
            )

        output = issue(device[:32].lower() + "\r\n " + device[32:].lower())
        checks.assertEqual(output.name, "PharmaSys.pharmalic")
        checks.assertEqual(setup(output), 0)
        original = output.read_bytes()
        output.unlink()
        checks.assertEqual(issue(device).read_bytes(), original)
        checks.assertEqual(issue(device), output)

        other_output = issue(other)
        checks.assertNotEqual(other_output.parent, output.parent)
        checks.assertEqual(setup(other_output), 4)
        output.write_bytes(b"unrelated file")
        checks.assertRaises(FileExistsError, issue, device)
        checks.assertEqual(output.read_bytes(), b"unrelated file")

    print("Direct activation passed validation, installer checks, re-export and overwrite protection.")


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())

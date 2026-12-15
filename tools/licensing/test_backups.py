"""Exercise the installed backup worker against synthetic records in a temporary directory."""
import base64
import concurrent.futures
import contextlib
import json
import os
from pathlib import Path
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile


def main(resources, activation_dir, test_schedule=True):
    with tempfile.TemporaryDirectory(prefix="PharmaSys backup QA ") as temporary:
        work = Path(temporary)
        helper = work / "StationSetup.exe"
        shutil.copy2(resources / helper.name, helper)
        shutil.copytree(resources / "backend", work / "backend")
        policy_file = work / "workstation.json"
        offline = work / "emergency"
        offline.mkdir()
        setup = [helper, "silent", activation_dir, policy_file, work]
        assert subprocess.run(setup, env={**os.environ, "PHARMASYS_OFFLINE_FOLDER": ""}, capture_output=True).returncode
        subprocess.run(setup, env={**os.environ, "PHARMASYS_OFFLINE_FOLDER": str(offline)}, check=True)
        policy = json.loads(policy_file.read_text(encoding="utf8"))
        # Windows may expand the runner's 8.3 TEMP path when saving the policy.
        configured = Path(policy.pop("offlineFolder"))
        assert configured.is_absolute() and configured.samefile(offline), (configured, offline)
        # Existing policies keep their local history until the next interactive setup.
        policy.update(folder=str(work / "local"), hours=24, days=7)
        policy_file.write_text(json.dumps(policy), encoding="utf8")
        account = work / "user"
        account.mkdir()
        if test_schedule:
            try:
                for _ in range(2):
                    subprocess.run([helper, "schedule", account], check=True)
            finally:
                subprocess.run([helper, "unschedule"], check=True)
        status = account / "backup-status.json"
        with contextlib.closing(sqlite3.connect(account / "pharmasys.db")) as db:
            for table in ("users", "medicines", "sales", "shifts", "warehouses", "suppliers",
                          "purchases", "treasury_entries", "supplier_packs"):
                db.execute(f"CREATE TABLE {table}(pharmacy_id TEXT, sample TEXT)")
                db.execute(f"INSERT INTO {table} VALUES('damanhour-university-hospital','QA')")
            db.commit()
        def backup():
            subprocess.run([helper, "backup", account], check=True)
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda _: backup(), range(2)))
        files = list((work / "local").rglob("*.sqlite3"))
        assert len(files) == 1
        local = files[0]
        with contextlib.closing(sqlite3.connect(local)) as restored:
            assert restored.execute("select sample from sales").fetchone() == ("QA",)
        expired = local.with_name("snapshot-20000101T010101000Z.sqlite3")
        expired.write_bytes(local.read_bytes())
        unrelated = local.with_name("manual.sqlite3")
        unrelated.touch()
        status.unlink()
        backup()
        assert unrelated.exists() and not expired.exists()
        policy.update(offlineFolder=str(offline), folder=str(offline))
        policy_file.write_text(json.dumps(policy), encoding="utf8")
        backup()
        status.unlink()
        backup()
        emergency_local, = offline.rglob("*.sqlite3")
        assert emergency_local.name == "latest.sqlite3"
        with contextlib.closing(sqlite3.connect(emergency_local)) as restored:
            assert restored.execute("select sample from sales").fetchone() == ("QA",)
        # Use a separate new emergency folder when enabling encrypted sync.
        offline = work / "encrypted emergency"
        offline.mkdir()
        cloud = work / "OneDrive QA"
        cloud.mkdir()
        secret = secrets.token_urlsafe(22)
        script = ("Add-Type -AssemblyName System.Security;"
                  "$b=[Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd());"
                  "[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,'LocalMachine')))")
        protected = subprocess.check_output(["powershell.exe","-NoProfile","-NonInteractive","-Command",script],
                                            text=True,input=secret)
        policy.update(mode="cloud", folder=str(cloud), protectedKey=protected, offlineFolder=str(offline), provider="OneDrive")
        policy_file.write_text(json.dumps(policy), encoding="utf8")
        backup()
        encrypted, = cloud.rglob("*.psbackup")
        emergency, = offline.rglob("*.psbackup")
        assert emergency.read_bytes() == encrypted.read_bytes()
        policy["folder"] = str(work / "unavailable")
        policy_file.write_text(json.dumps(policy), encoding="utf8")
        assert subprocess.run([helper, "backup", account]).returncode == 1
        assert list(offline.rglob("*.psbackup")) == [emergency]
        assert emergency.read_bytes() != encrypted.read_bytes()
        assert json.loads(status.read_text(encoding="utf8"))["error"]
        assert not list(offline.rglob("*.sqlite3"))
        Path(policy["folder"]).mkdir()
        backup()
        assert not json.loads(status.read_text(encoding="utf8"))["error"]
        assert list(Path(policy["folder"]).rglob("*.psbackup"))
        assert not list(cloud.rglob("*.sqlite3"))
        assert encrypted.read_bytes()[:8] == b"PHARMAB1"
        output = work / "recovered.sqlite3"
        def recover(password):
            return subprocess.run([helper,"restore-file",encrypted,output],input=password+"\n",text=True,capture_output=True)
        assert recover("wrong passphrase").returncode and not output.exists()
        recover(secret).check_returncode()
        with contextlib.closing(sqlite3.connect(output)) as db:
            assert db.execute("pragma quick_check").fetchone() == ("ok",)
            assert db.execute("select sample from sales").fetchone() == ("QA",)
        output.unlink()
        altered = bytearray(encrypted.read_bytes())
        altered[42] ^= 1
        encrypted.write_bytes(altered)
        assert recover(secret).returncode and not output.exists()
        # No Google account in the test profile. This must still produce exactly one
        # encrypted emergency copy and must not mistake a local write for an upload.
        policy.update(mode="drive", station="host", hours=6, folder=str(offline), provider="Google Drive")
        policy_file.write_text(json.dumps(policy), encoding="utf8")
        backup()
        drive_state = json.loads(status.read_text(encoding="utf8"))
        assert drive_state["driveCode"] == 11 and not drive_state["driveUploaded"]
        assert drive_state["lastOffline"] and not drive_state["location"]
        before = emergency.read_bytes()
        backup()
        assert emergency.read_bytes() == before
        subprocess.run([helper, "backup-now", account], check=True)
        after = emergency.read_bytes()
        assert after != before and after.startswith(b"PHARMAB1")
        policy.update(station="client")
        policy_file.write_text(json.dumps(policy), encoding="utf8")
        subprocess.run([helper, "backup-now", account], check=True)
        assert emergency.read_bytes() == after
        assert not list(offline.rglob("*.sqlite3"))
        print("Backup worker verified concurrency, retention, unrelated files, encrypted snapshots, restore and tamper detection.")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())

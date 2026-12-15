"""No real browser, Google account, network storage or pharmacy data is used."""
import hashlib
import json
import os
from pathlib import Path
import sys
import threading
from urllib.parse import parse_qs, urlsplit
from urllib.request import urlopen

import pytest

pytest.importorskip("requests")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import desktop_drive as drive  # noqa: E402

IDENTITY = "A" * 20
STAMP = "20260101T120000123Z"


def test_oauth_local_callback_and_minimal_permissions(monkeypatch, tmp_path):
    source = tmp_path / "config.json"
    source.write_text(json.dumps({"web": {}}))
    with pytest.raises(drive.DriveError):
        drive.desktop_client(source)
    source.write_text(json.dumps({"installed": {"client_id":"demo.apps.googleusercontent.com",
                             "client_secret":"demo-secret", "auth_uri":"https://invalid.example"}}))
    config = drive.desktop_client(source)
    assert "auth_uri" not in config
    sent = {}

    def browse(url):
        assert url.startswith(drive.AUTH + "?")
        params = parse_qs(urlsplit(url).query)
        assert params["scope"] == [drive.SCOPE] and params["access_type"] == ["offline"]
        assert params["code_challenge_method"] == ["S256"]
        redirect = params["redirect_uri"][0]
        assert redirect.startswith("http://127.0.0.1:")
        sent.update(params)
        callback = redirect + "?state=" + params["state"][0] + "&code=test-code"
        threading.Thread(target=lambda: urlopen(callback,timeout=4).close(), daemon=True).start()

    def exchange(values):
        challenge = drive.base64.urlsafe_b64encode(hashlib.sha256(values["code_verifier"].encode()).digest())
        assert challenge.decode().rstrip("=") == sent["code_challenge"][0]
        assert values["code"] == "test-code"
        return {"refresh_token":"temporary", "scope":drive.SCOPE}

    monkeypatch.setattr(os, "startfile", browse, raising=False)
    monkeypatch.setattr(drive,"exchange",exchange)
    assert drive.authorize(config)["refresh_token"] == "temporary"


@pytest.mark.skipif(sys.platform != "win32", reason="DPAPI is Windows-only")
def test_current_user_storage(tmp_path):
    pytest.importorskip("win32crypt")
    token = tmp_path/"access.bin"
    drive.protect(token, {"refresh_token":"private-test-value"})
    assert b"private-test-value" not in token.read_bytes()
    assert drive.credentials(token) == {"refresh_token":"private-test-value"}


def test_setup_connects_with_bundled_desktop_config_only(monkeypatch, tmp_path):
    installed = {"client_id": "demo.apps.googleusercontent.com", "client_secret": "demo-secret"}
    monkeypatch.setattr(drive.sys, "executable", str(tmp_path / "backend" / "PharmaSysBackend.exe"))
    data = tmp_path / "user"
    saved = {}
    monkeypatch.setattr(drive, "protect", lambda path, value: saved.update({path: value}))
    monkeypatch.setattr(drive, "authorize", lambda client: client)
    args = ["connect", str(data), "bundled"]
    assert drive.main(args) != 0 and not saved
    (tmp_path / "drive-desktop.json").write_text(json.dumps({
        "installed": {**installed, "refresh_token": "must-not-be-imported"}
    }))
    assert drive.main(args) == 0
    assert saved == {data / drive.ACCESS: installed}


class Response:
    def __init__(self, data=None, status=200, **headers):
        self.headers = headers
        self.status_code = status
        self.data = data

    def json(self):
        return self.data


def test_backup_upload_checks_integrity_and_limits_retention(tmp_path,monkeypatch):
    source = tmp_path / "encrypted"
    source.write_bytes(b"PHARMAB1" + os.urandom(128))
    monkeypatch.setattr(drive, "CHUNK", 64)
    monkeypatch.setattr(drive, "exchange", lambda values: {"access_token":"temporary"})
    client = drive.Drive({"refresh_token":"temporary"},IDENTITY)
    received = bytearray()
    trashed = []

    def request(method,url,**kwargs):
        assert kwargs["allow_redirects"] is False
        if method=="GET":
            q = kwargs["params"]["q"]
            assert IDENTITY in q
            if "mimeType" in q:
                return Response({"files":[]})
            assert "'my-folder' in parents" in q
            item = dict(name="snapshot-20200101T100000000Z.psbackup",appProperties={"kind":"snapshot-v1"})
            return Response({"files":[dict(item,id="old"),dict(item,id="unrelated",name="manual.psbackup"),
                                      dict(item,id="current")]})
        if method=="POST" and url==drive.FILES:
            assert kwargs["json"]["mimeType"] == drive.FOLDER
            return Response({"id":"my-folder"})
        if url==drive.UPLOAD:
            assert kwargs["json"]["parents"]==["my-folder"]
            return Response(Location=drive.UPLOAD+"?upload_id=example")
        if method=="PUT":
            received.extend(kwargs["data"])
            if len(received)<source.stat().st_size:
                return Response(status=308,Range=f"bytes=0-{len(received)-1}")
            return Response(dict(size=str(len(received)),id="current",sha256Checksum=hashlib.sha256(received).hexdigest()))
        assert method=="PATCH" and kwargs["json"]=={"trashed":True}
        trashed.append(url)
        return Response({})

    monkeypatch.setattr(client.http,"request",request)
    assert client.upload(source,STAMP,30)==0
    assert received==source.read_bytes()
    assert trashed==[drive.FILES+"/old"]
    source.write_bytes(b"SQLite format 3\x00" + os.urandom(200))
    with pytest.raises(drive.DriveError):
        client.upload(source,STAMP,30)

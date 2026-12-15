"""Google Drive desktop authorization and encrypted backup delivery. No HTTP API exposure."""
import base64
from datetime import datetime, timedelta, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import time
import sys
from urllib.parse import parse_qs, urlencode, urlsplit

import requests


SCOPE = "https://www.googleapis.com/auth/drive.file"
AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"
FILES = "https://www.googleapis.com/drive/v3/files"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"
ACCESS = "drive-access.bin"
FOLDER = "application/vnd.google-apps.folder"
CHUNK = 8 * 1024 * 1024


class DriveError(Exception):
    def __init__(self, code):
        self.code = code


def protect(file: Path, auth: dict):
    import win32crypt
    data = win32crypt.CryptProtectData(json.dumps(auth).encode(), "PharmaSys Drive", None, None, None, 1)
    tmp = file.with_suffix("." + secrets.token_hex(8) + ".tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, file)
    finally:
        tmp.unlink(missing_ok=True)


def credentials(file: Path):
    import win32crypt
    try:
        return json.loads(win32crypt.CryptUnprotectData(file.read_bytes(), None, None, None, 1)[1])
    except Exception as exc:
        raise DriveError(11) from exc


def desktop_client(file: Path):
    try:
        if file.stat().st_size > 65536:
            raise ValueError
        data = json.loads(file.read_text(encoding="utf-8-sig"))["installed"]
        if not re.fullmatch(r"[\w-]+\.apps\.googleusercontent\.com", data["client_id"]) or not data["client_secret"]:
            raise ValueError
        # Never accept authorization or upload URLs from an imported file.
        return {k: data[k] for k in ("client_id", "client_secret")}
    except (ValueError, KeyError, TypeError, OSError) as exc:
        raise DriveError(10) from exc


def exchange(fields):
    response = requests.post(TOKEN, data=fields, timeout=(8, 30), allow_redirects=False)
    if response.status_code in (400, 401):
        raise DriveError(11)
    if response.status_code != 200:
        raise DriveError(13)
    return response.json()


def authorize(client):
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    result = {}

    class Callback(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            url = urlsplit(self.path)
            values = parse_qs(url.query)
            if url.path != "/" or values.get("state") != [state]:
                self.send_error(400)
                return
            result["code"] = values.get("code", [""])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=UTF-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(b"Return to PharmaSys to check the connection. You can close this tab.")

    with HTTPServer(("127.0.0.1", 0), Callback) as server:
        server.timeout = 1
        redirect = f"http://127.0.0.1:{server.server_port}/"
        query = urlencode(dict(client_id=client["client_id"], response_type="code", scope=SCOPE,
                               redirect_uri=redirect, state=state, access_type="offline", prompt="consent",
                               code_challenge=challenge, code_challenge_method="S256"))
        os.startfile(AUTH + "?" + query)
        deadline = time.monotonic() + 300
        while not result and time.monotonic() < deadline:
            server.handle_request()
    if not result.get("code"):
        raise DriveError(12)
    tokens = exchange(dict(client, code=result["code"], redirect_uri=redirect,
                           code_verifier=verifier, grant_type="authorization_code"))
    if not tokens.get("refresh_token") or SCOPE not in tokens.get("scope", SCOPE).split():
        raise DriveError(11)
    return dict(client, refresh_token=tokens["refresh_token"])


class Drive:
    def __init__(self, auth, identity):
        if not re.fullmatch("[0-9A-F]{20}", identity):
            raise DriveError(14)
        self.identity = identity
        tokens = exchange(dict(auth, grant_type="refresh_token"))
        self.http = requests.Session()
        self.http.headers.update(Authorization="Bearer " + tokens["access_token"])

    def call(self, method, url, **options):
        response = self.http.request(method, url, allow_redirects=False, timeout=(10, 90), **options)
        if response.status_code == 401:
            raise DriveError(11)
        if not 200 <= response.status_code < 300 and response.status_code != 308:
            raise DriveError(13)
        return response

    def list_files(self, query):
        selector = "appProperties has { key='pharmasysStation' and value='" + self.identity + "' }"
        params = dict(q=selector + " and trashed=false and " + query, spaces="drive", pageSize=100,
                      fields="nextPageToken,files(id,name,createdTime,appProperties)")
        while True:
            batch = self.call("GET", FILES, params=params).json()
            for item in batch.get("files", []):
                if re.fullmatch(r"[\w-]+", item["id"]):
                    yield item
            if not batch.get("nextPageToken"):
                break
            params["pageToken"] = batch["nextPageToken"]

    def folder(self):
        existing = next(self.list_files(f"mimeType='{FOLDER}' and 'root' in parents"), None)
        if existing:
            return existing["id"]
        item = dict(mimeType=FOLDER, name="PharmaSys Backups - " + self.identity,
                    appProperties={"pharmasysStation": self.identity})
        return self.call("POST", FILES, json=item, params={"fields": "id"}).json()["id"]

    def upload(self, source: Path, stamp, days):
        size = source.stat().st_size
        if size < 88 or not re.fullmatch(r"\d{8}T\d{9}Z", stamp) or not 1 <= days <= 3650:
            raise DriveError(14)
        with source.open("rb") as file:
            if file.read(8) != b"PHARMAB1":
                raise DriveError(14)
            folder = self.folder()
            metadata = {"name": "snapshot-" + stamp + ".psbackup", "parents": [folder],
                        "appProperties": {"pharmasysStation": self.identity, "kind": "snapshot-v1"}}
            start = self.call("POST", UPLOAD, params={"uploadType": "resumable", "fields": "id,size,sha256Checksum"},
                              headers={"X-Upload-Content-Type": "application/octet-stream",
                                       "X-Upload-Content-Length": str(size)}, json=metadata)
            url = start.headers["Location"]
            dest = urlsplit(url)
            if dest.scheme != "https" or dest.netloc != "www.googleapis.com" or not dest.path.startswith("/upload/"):
                raise DriveError(13)
            digest = hashlib.sha256()
            file.seek(0)
            while file.tell() < size:
                offset = file.tell()
                chunk = file.read(CHUNK)
                if not chunk:
                    raise DriveError(14)
                digest.update(chunk)
                end = file.tell() - 1
                reply = self.call("PUT", url, data=chunk, headers={
                    "Content-Type": "application/octet-stream", "Content-Range": f"bytes {offset}-{end}/{size}"})
                if end + 1 < size:
                    if reply.status_code != 308 or reply.headers.get("Range") != f"bytes=0-{end}":
                        raise DriveError(13)
                elif reply.status_code not in (200, 201):
                    raise DriveError(13)
            uploaded = reply.json()
            if int(uploaded["size"]) != size or uploaded.get("sha256Checksum") != digest.hexdigest():
                raise DriveError(13)
        try:
            self.expire(folder, uploaded["id"], days)
        except (DriveError, requests.RequestException, KeyError, ValueError):
            # A cleanup failure must not turn a verified upload into a duplicate upload.
            return 16
        return 0

    def expire(self, folder, current, days):
        cutoff = datetime.now(timezone.utc) - timedelta(days=days)
        query = f"'{folder}' in parents and createdTime < '{cutoff.strftime('%Y-%m-%dT%H:%M:%SZ')}'"
        stale = list(self.list_files(query))
        for item in stale:
            if (item["id"] != current and item.get("appProperties", {}).get("kind") == "snapshot-v1"
                    and re.fullmatch(r"snapshot-\d{8}T\d{9}Z\.psbackup", item["name"])):
                self.call("PATCH", FILES + "/" + item["id"], json={"trashed": True})


def main(args):
    try:
        action, directory, *rest = args
        access = Path(directory) / ACCESS
        if action == "connect" and len(rest) == 1:
            if rest[0] == "bundled":
                client = desktop_client(Path(sys.executable).parent.parent / "drive-desktop.json")
            else:
                client = desktop_client(Path(rest[0])) if rest[0] != "-" else credentials(access)
            client = {k: client[k] for k in ("client_id", "client_secret")}
            protect(access, authorize(client))
            return 0
        if action == "upload" and len(rest) == 4:
            file, identity, stamp, days = rest
            return Drive(credentials(access), identity).upload(Path(file), stamp, int(days))
        return 14
    except DriveError as exc:
        return exc.code
    except (requests.ConnectionError, requests.Timeout):
        return 15
    except Exception:
        # Never include token responses, request URLs or local paths in process logs.
        return 13

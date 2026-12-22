"""Readable operation IDs and response statuses captured from 53704b9."""

from pathlib import Path

from app.main import app


def test_http_surface():
    operations = [
        f"{method.upper()} {path} {operation['operationId']} {','.join(sorted(operation['responses']))}"
        for path, methods in app.openapi()["paths"].items()
        for method, operation in methods.items()
    ]
    assert sorted(operations) == Path(__file__).with_name("http-contract.txt").read_text().splitlines()

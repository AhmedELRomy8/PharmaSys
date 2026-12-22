"""Fast checks for architectural regressions. No server or database required."""

import ast
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"


def imports(node):
    if isinstance(node, ast.ImportFrom):
        yield node.module or ""
    elif isinstance(node, ast.Import):
        yield from (alias.name for alias in node.names)


def test_dependency_direction():
    forbidden = {
        "repositories": ("app.services", "app.api", "fastapi"),
        "services": ("app.api", "fastapi", "sqlite3"),
        "commands": ("app.api", "app.services", "app.repositories", "fastapi", "sqlalchemy"),
        "api": ("sqlite3", "sqlalchemy.orm", "sqlalchemy.dialects"),
    }
    errors = []
    for layer, prefixes in forbidden.items():
        for source in (APP / layer).rglob("*.py"):
            for node in ast.walk(ast.parse(source.read_text(encoding="utf8"))):
                for module in imports(node):
                    if module.startswith(prefixes) or (
                        module == "sqlalchemy" and layer in {"api", "services"}
                    ):
                        errors.append((source.name, node.lineno, module))
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                    if layer == "api" and ast.unparse(node.func.value) in {"db", "session"}:
                        errors.append((source.name, node.lineno, node.func.attr))
                    if layer == "api" and isinstance(node.func.value, ast.Call):
                        constructor = ast.unparse(node.func.value.func)
                        if constructor.endswith("Repository"):
                            errors.append((source.name, node.lineno, constructor))
                    if layer == "services" and node.func.attr in {"execute", "scalar", "scalars", "stream"}:
                        errors.append((source.name, node.lineno, node.func.attr))
    assert errors == []

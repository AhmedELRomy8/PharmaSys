from pathlib import Path
import subprocess
import sys
import venv


BACKEND = Path(__file__).resolve().parent
BUILD = BACKEND / "build" / "pyinstaller"
OUTPUT = BACKEND / "dist"
VENV = BACKEND / ".venv"


def build_python() -> Path:
    executable = VENV / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    if not executable.exists():
        venv.EnvBuilder(with_pip=True).create(VENV)

    subprocess.run(
        [
            str(executable),
            "-m",
            "pip",
            "install",
            "--disable-pip-version-check",
            "-r",
            str(BACKEND / "requirements-desktop.txt"),
        ],
        check=True,
        cwd=BACKEND,
    )
    return executable


def main() -> None:
    python = build_python()
    command = [
        str(python),
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--name",
        "PharmaSysBackend",
        "--distpath",
        str(OUTPUT),
        "--workpath",
        str(BUILD),
        "--specpath",
        str(BUILD),
        "--paths",
        str(BACKEND),
        "--collect-submodules",
        "app",
        "--add-data",
        f"{BACKEND / 'app/data'}:app/data",
        "--collect-submodules",
        "aiosqlite",
        "--hidden-import",
        "sqlalchemy.dialects.sqlite.aiosqlite",
        str(BACKEND / "run_desktop.py"),
    ]
    subprocess.run(command, check=True, cwd=BACKEND)


if __name__ == "__main__":
    main()

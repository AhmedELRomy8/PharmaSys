"""Build the publisher's standalone Windows utility, separate from client setup."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DESKTOP = ROOT.parents[1] / "src/frontend/desktop"
BUILD = ROOT / "build/keygen"


def main():
    icon = DESKTOP / "assets/pharmasys.ico"
    subprocess.run(
        [
            sys.executable,
            "-m",
            "PyInstaller",
            "--noconfirm",
            "--onefile",
            "--windowed",
            "--noupx",
            "--name",
            "PharmaSys-KeyGen",
            "--distpath",
            str(ROOT / "dist"),
            "--workpath",
            str(BUILD),
            "--specpath",
            str(BUILD),
            "--icon",
            str(icon),
            "--add-data",
            f"{icon}:assets",
            "--add-data",
            f"{DESKTOP / 'setup/publisher.xml'}:setup",
            str(ROOT / "keygen.py"),
        ],
        cwd=ROOT,
        check=True,
    )


if __name__ == "__main__":
    main()

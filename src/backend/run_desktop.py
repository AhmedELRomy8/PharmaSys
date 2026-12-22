import os
from pathlib import Path
import sys


def main():
    if sys.argv[1:2] == ["--drive"]:
        from desktop_drive import main as drive_main

        sys.exit(drive_main(sys.argv[2:]))
    if sys.argv[1:] == ["--station-certificate"]:
        from desktop_certificate import issue

        issue()
        return
    if len(sys.argv) == 4 and sys.argv[1] == "--snapshot":
        from app.repositories.sqlite_backup import write_snapshot

        write_snapshot(Path(sys.argv[2]), Path(sys.argv[3]), os.environ.get("PHARMASYS_DEFAULT_PHARMACY_ID", "damanhour-university-hospital"))
        return
    import uvicorn
    from app.main import app

    uvicorn.run(
        app,
        host=os.environ.get("PHARMASYS_HOST", "127.0.0.1"),
        port=int(os.environ.get("PHARMASYS_PORT", "8000")),
        log_level="error",
        access_log=False,
    )


if __name__ == "__main__":
    main()

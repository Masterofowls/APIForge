"""Writes latest.json, the file that installed copies read to find a newer version.

Usage: update_manifest.py <version> <folder with packages and signatures> <base URL of the files>
"""

import json
import sys
from datetime import UTC, datetime
from pathlib import Path

# The keys without a package type serve copies that do not know how they were installed.
PLATFORMS = {
    "windows-x86_64": "APIForge_{version}_x64-setup.exe",
    "windows-x86_64-nsis": "APIForge_{version}_x64-setup.exe",
    "linux-x86_64": "APIForge_{version}_amd64.AppImage",
    "linux-x86_64-appimage": "APIForge_{version}_amd64.AppImage",
    "linux-x86_64-deb": "APIForge_{version}_amd64.deb",
}


def main() -> None:
    version, folder, base_url = sys.argv[1], Path(sys.argv[2]), sys.argv[3].rstrip("/")
    platforms = {}
    for platform, pattern in PLATFORMS.items():
        name = pattern.format(version=version)
        if not (folder / name).is_file():
            sys.exit(f"{name} is missing in {folder}")
        signature = (folder / f"{name}.sig").read_text(encoding="utf-8").strip()
        platforms[platform] = {"signature": signature, "url": f"{base_url}/{name}"}
    manifest = {
        "version": version,
        "pub_date": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": platforms,
    }
    (folder / "latest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

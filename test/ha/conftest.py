"""Home Assistant tests of the integration; see test_legacy_move.py for how to run them.

They need the integration as it was before the rename next to the current one, and a controller
to talk to. Both are set up here: 0.1.124's custom_components/immich_frame comes out of git, and
the controller is started from this checkout with an empty data folder.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request

import pytest
import pytest_socket

REPO = Path(__file__).resolve().parents[2]
LEGACY_REF = "150270d3"  # 0.1.124, the last commit with custom_components/immich_frame

# custom_components must be this tree before Home Assistant mounts the one of its testing config
_tree = Path(tempfile.mkdtemp(prefix="immich-frame-ha-"))
(_tree / "custom_components").mkdir()
(_tree / "custom_components" / "__init__.py").touch()
(_tree / "custom_components" / "immich_frame_controller").symlink_to(
    REPO / "custom_components" / "immich_frame_controller"
)
_archive = subprocess.run(
    ["git", "-C", str(REPO), "archive", LEGACY_REF, "custom_components/immich_frame"],
    check=True,
    capture_output=True,
).stdout
(_tree / "legacy.tar").write_bytes(_archive)
with tarfile.open(_tree / "legacy.tar") as tar:
    tar.extractall(_tree, filter="data")
sys.path.insert(0, str(_tree))
import custom_components  # noqa: E402, F401


@pytest.fixture(scope="session")
def controller_url() -> str:
    """A controller with the frames `kitchen` and `toss-front`, and no Immich behind it."""
    pytest_socket.enable_socket()
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    env = {
        **os.environ,
        "PORT": str(port),
        "DATA_DIR": str(_tree / "data"),
        "IMMICH_INTERNAL_URL": "http://127.0.0.1:9",
        "IMMICH_API_KEY": "none",
        "KIOSK_INTERNAL_URL": "http://127.0.0.1:9",
        "LOCAL_PUBLIC_CONTROLLER_URL": url,
        "LOCAL_PUBLIC_KIOSK_URL": "http://127.0.0.1:9",
        "DEFAULT_FRAME_ID": "kitchen",
        "DEFAULT_FRAME_NAME": "Kitchen",
        "ALBUM_REFRESH_INTERVAL_SECONDS": "0",
    }
    # cwd outside the checkout, so a developer's .env is not read
    process = subprocess.Popen(
        [str(REPO / "node_modules" / ".bin" / "tsx"), str(REPO / "src" / "index.ts")],
        cwd=_tree,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(f"{url}/api/health", timeout=1)
                break
            except OSError:
                time.sleep(0.2)
        else:
            raise RuntimeError("The controller did not start; run `npm ci` first")
        urllib.request.urlopen(
            urllib.request.Request(
                f"{url}/api/devices",
                data=json.dumps({"id": "toss-front", "name": "Toss Front"}).encode(),
                headers={"content-type": "application/json"},
            )
        )
        yield url
    finally:
        process.terminate()
        process.wait(10)

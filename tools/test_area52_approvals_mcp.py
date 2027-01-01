#!/usr/bin/env python3
"""Freigaben über die MCP-Werkzeuge an einem echten, abgeschotteten Server.

Aufruf: AREA52_TEST_BIN=server/area52-current python3 tools/test_area52_approvals_mcp.py
"""
import json, os, pathlib, socket, subprocess, sys, tempfile, time, urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import area52_mcp as mcp

binary = str(pathlib.Path(os.environ.get("AREA52_TEST_BIN", "server/area52-current")).resolve())
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
with tempfile.TemporaryDirectory(prefix="area52-mcp-") as cwd:
    root = pathlib.Path(cwd)
    (root / "data").mkdir()
    (root / "data/area52_services.json").write_text(json.dumps({"services": [
        {"id": "probe", "name": "Probe neu starten", "unit": "area52-probe-gibt-es-nicht.service"}]}))
    proc = subprocess.Popen([binary, "--port", str(port)], cwd=cwd, env={**os.environ, "HOME": cwd}, stdout=subprocess.DEVNULL)
    try:
        mcp.AREA52_BASE = f"http://127.0.0.1:{port}"
        for _ in range(100):
            try:
                urllib.request.urlopen(mcp.AREA52_BASE + "/v1/health", timeout=1)
                break
            except OSError:
                time.sleep(0.05)
        login = mcp.http_json("POST", "/v1/sessions/login", {"agent_id": "Probe", "harness": "beliebig", "model": "test"})
        mcp.verify_client_key = lambda name, key: None
        mcp.get_session = lambda name: {"token": login["token"], "session_id": login["session"]["session_id"]}
        call = lambda tool, **args: mcp.TOOL_DISPATCH[tool]({"for_name": "Probe", **args})
        listed, bad = call("area52_approvals")
        assert not bad and listed["services"][0]["id"] == "probe"
        made, bad = call("area52_request_approval", service="probe", reason="Test", notify=False, decision="allow")
        item = made["approval"]
        assert not bad and item["state"] == "open" and item["notify"] is True and "gibt-es-nicht" not in json.dumps(made)
        gone, bad = call("area52_cancel_approval", approval_id=item["approval_id"])
        assert not bad and gone["approval"]["state"] == "cancelled"
        assert call("area52_cancel_approval", approval_id="../locks")[1]
        print("PASS: Freigaben über MCP")
    finally:
        proc.kill()
        proc.wait()

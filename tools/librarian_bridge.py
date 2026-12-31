#!/usr/bin/env python3
"""Existing source-tree units still use this path. New installations use the plugin."""
from pathlib import Path
import runpy

if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/librarian/bridge.py"), run_name="__main__")

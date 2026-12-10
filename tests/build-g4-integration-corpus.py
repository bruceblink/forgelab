#!/usr/bin/env python3
"""Test-only entry to the common reviewed input builder."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "runner/builder"))
from reviewed_inputs import main

if __name__ == "__main__":
    sys.exit(main())

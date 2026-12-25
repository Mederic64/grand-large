# SPDX-License-Identifier: GPL-3.0-only
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("build", ROOT / "scripts/build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


class PublicBuildTests(unittest.TestCase):
    def test_asset_free_build(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / "app.html"
            build.build(output=out)
            s = out.read_text(encoding="utf-8")
            self.assertIn("globalThis.GRAND_LARGE_RESOURCES={};", s)
            self.assertIn("connect-src 'none'", s)
            self.assertIn("GNU GENERAL PUBLIC LICENSE", s)
            self.assertNotIn("raw.githubusercontent.com", s)
            self.assertNotIn("fetch(", s)

    def test_optional_synthetic_local_pack(self):
        with tempfile.TemporaryDirectory() as td:
            resource = Path(td) / "test.json"
            resource.write_text(json.dumps({
                "catalogue": {"900001": ["Sample unit", "STR", "4", "900001"]},
                "evolutionGraph": {}
            }), encoding="utf-8")
            out = Path(td) / "app.html"
            build.build(resource, out)
            self.assertIn("Sample unit", out.read_text(encoding="utf-8"))

    def test_reject_unexpected_fields(self):
        with tempfile.TemporaryDirectory() as td:
            resource = Path(td) / "test.json"
            resource.write_text(json.dumps({"unexpected": "test"}), encoding="utf-8")
            with self.assertRaises(ValueError):
                build.load_resources(resource)


if __name__ == "__main__":
    unittest.main()

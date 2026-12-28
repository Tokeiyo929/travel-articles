import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tools import build_content as build


class ContentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.book, cls.assets = build.compile_journal()

    def test_complete_media(self):
        seen = set()
        for trip in self.book["trips"]:
            source = (build.ROOT / f"trip{trip['id']}.md").read_text(encoding="utf-8")
            seen.update(re.findall(r'images/[^"()\s]+', source))
            self.assertEqual(source.count("<video"), sum(b["kind"] == "video" for b in trip["blocks"]))
            self.assertEqual(source.count("!["), len(trip["photos"]))
            self.assertNotIn("images/", "\n".join(b["text"] for b in trip["blocks"]))
            self.assertEqual([i for b in trip["blocks"] for i in b.get("indices", [])],
                             list(range(len(trip["photos"]))))
        self.assertEqual(seen, self.assets)
        for file in self.assets:
            with (build.ROOT / file).open("rb") as f:
                magic = f.read(12)
            if file.endswith(".mp4"):
                self.assertEqual(magic[4:8], b"ftyp")
            elif file.endswith(".webp"):
                self.assertEqual(magic[8:], b"WEBP")
            elif file.endswith(".jpg"):
                self.assertTrue(magic.startswith(b"\xff\xd8\xff"))

    def test_no_local_archives(self):
        for file in ["../secret", "images/../README.md", ".local/private.jpg", "images/missing.jpg"]:
            with self.assertRaises(ValueError):
                build.media(file, set())

    def test_catalog_contains_keys_without_bundled_media(self):
        with TemporaryDirectory() as temp:
            out = Path(temp) / "Journal"
            (out / "images").mkdir(parents=True)
            old = {"trips": [{"cover": "images/obsolete.mp4", "photos": [], "blocks": []}]}
            (out / "catalog.json").write_text(json.dumps(old))
            (out / "images/obsolete.mp4").write_bytes(b"old")
            build.write_catalog(out, *build.compile_journal())
            catalog = out / "catalog.json"
            self.assertEqual([p for p in out.rglob("*") if p.is_file()], [catalog])
            keys = set()
            for trip in json.loads(catalog.read_text(encoding="utf-8"))["trips"]:
                keys.add(trip["cover"])
                keys.update(photo["path"] for photo in trip["photos"])
                for block in trip["blocks"]:
                    if block["kind"] == "video":
                        keys.update((block["poster"], block["path"]))
            self.assertEqual(keys, {build.media_key(path) for path in self.assets})
            for key in keys:
                self.assertRegex(key, r"^[0-9a-f]{64}\.(?:webp|jpe?g|png|mp4)$")

    def test_atlas(self):
        trips = {t["id"] for t in self.book["trips"]}
        self.assertTrue(trips.issubset({c["trip"] for c in self.book["cities"]}))
        self.assertTrue(all(c["days"] >= 1 for c in self.book["cities"]))
        labels = {c["name"]: c["labelBelow"] for c in self.book["cities"]}
        for a, b in [("新山", "新加坡"), ("东京", "大阪")]:
            self.assertNotEqual(labels[a], labels[b])
        for route in self.book["routes"]:
            self.assertEqual(route["points"][0], build.point(route["from"]))
            self.assertEqual(route["points"][-1], build.point(route["to"]))
            if route["mode"] != "flight":
                self.assertEqual(len(route["points"]), 2)
        for segment in self.book["tracks"]:
            self.assertGreaterEqual(len(segment), 2)
            for a, b in zip(segment, segment[1:]):
                self.assertLessEqual(build.distance(a, b), 50000)

    def test_overlap_and_discontinuities(self):
        cities = [dict(lat=2, lng=102), dict(lat=2, lng=102.1)]
        days = [dict(date=d, points=[[2, 102.01], [2, 102.02], [5, 103], [5, 103.01]])
                for d in ["2026-01-01", "2026-01-02"]]
        self.assertEqual(len(build.build_tracks(days, cities)), 4)
        self.assertEqual([c["days"] for c in cities], [2, 1])

    def test_xcode_sources(self):
        app = build.ROOT / "ios/App"
        project = (app / "App.xcodeproj/project.pbxproj").read_text(encoding="utf-8")
        files = set(re.findall(r'path = "([^"]+\.swift)"', project))
        self.assertEqual(files, {p.relative_to(app / "App").as_posix() for p in (app / "App").rglob("*.swift")})

    def test_track_credentials(self):
        from track_utils import database_url
        with patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(SystemExit):
                database_url()
        for name in ["pull_trackpoints.py", "pull_trackpoints_all.py", "track_utils.py"]:
            self.assertNotRegex((build.ROOT / name).read_text(encoding="utf-8"), r"postgres(?:ql)?://[^\s@]+@")


if __name__ == "__main__":
    unittest.main()

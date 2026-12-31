import hashlib
import io
import plistlib
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from tools.check_release import check_release

ORIGIN = "https://journal.example.org"


def package(extra=None, file=None):
    data = io.BytesIO()
    with ZipFile(data, "w") as ipa:
        root = "Payload/App.app/"
        info = {"CFBundleIdentifier": "com.tokeiyo929.traveljournal",
                "CFBundleVersion": "14", "CFBundleExecutable": "App"}
        info.update({"TrackServiceURL": ORIGIN} if extra is None else extra)
        ipa.writestr(root + "Info.plist", plistlib.dumps(info))
        ipa.writestr(root + "App", b"mock")
        ipa.writestr(root + "Journal/catalog.json", b'{"trips":[]}')
        if file:
            ipa.writestr(root + file, b"unexpected")
    return data


@patch("tools.check_release.SERVICE_ORIGIN_SHA256", hashlib.sha256(ORIGIN.encode()).hexdigest())
class ReleaseTests(unittest.TestCase):
    def test_expected_build(self):
        check_release(package(), 14)
        with self.assertRaises(ValueError):
            check_release(package(), 15)

    def test_service_must_match_approved_origin(self):
        with self.assertRaises(ValueError):
            check_release(package({}), 14)
        for url in ["", 123, "http://journal.example.org", "https://example.invalid",
                    "https://user:pass@journal.example.org", ORIGIN + "?token=x",
                    ORIGIN + "#fragment", ORIGIN + "/private"]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                check_release(package({"TrackServiceURL": url}), 14)
        with self.assertRaises(ValueError):
            check_release(package({"TrackServiceURL": ORIGIN, "TrackHistoryURL": ORIGIN}), 14)

    def test_private_files(self):
        for file in ["Journal/images/photo.jpg", "atlas.sqlite", ".local/journal-publish.token", "private.ipa"]:
            with self.subTest(file=file), self.assertRaises(ValueError):
                check_release(package(file=file), 14)

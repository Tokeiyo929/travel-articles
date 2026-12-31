import io
import plistlib
import unittest
from zipfile import ZipFile

from tools.check_release import check_release


def package(extra=None, file=None):
    data = io.BytesIO()
    with ZipFile(data, "w") as ipa:
        root = "Payload/App.app/"
        info = {"CFBundleIdentifier": "com.tokeiyo929.traveljournal",
                "CFBundleVersion": "14", "CFBundleExecutable": "App"}
        info.update(extra or {})
        ipa.writestr(root + "Info.plist", plistlib.dumps(info))
        ipa.writestr(root + "App", b"mock")
        ipa.writestr(root + "Journal/catalog.json", b'{"trips":[]}')
        if file:
            ipa.writestr(root + file, b"unexpected")
    return data


class ReleaseTests(unittest.TestCase):
    def test_expected_build(self):
        check_release(package(), 14)
        with self.assertRaises(ValueError):
            check_release(package(), 15)

    def test_private_settings_and_files(self):
        for key in ["TrackServiceURL", "TrackHistoryURL"]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                check_release(package({key: "https://example.invalid"}), 14)
        for file in ["Journal/images/photo.jpg", "atlas.sqlite", ".local/journal-publish.token", "private.ipa"]:
            with self.subTest(file=file), self.assertRaises(ValueError):
                check_release(package(file=file), 14)

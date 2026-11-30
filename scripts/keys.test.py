import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("ranch_keys", Path(__file__).with_name("keys.py"))
keys = importlib.util.module_from_spec(spec)
spec.loader.exec_module(keys)


class MergeKeys(unittest.TestCase):
    def test_preserves_other_bindings_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "keys.json"
            target.write_text(json.dumps({"global": {"cmd-q": "app.quit"}, "mod:ranch-editor": {"alt-z": "custom"}}))
            keys.merge(target)
            first = target.read_text()
            keys.merge(target)
            self.assertEqual(target.read_text(), first)
            data = json.loads(first)
            self.assertEqual(data["global"]["cmd-q"], "app.quit")
            self.assertEqual(data["global"], {"cmd-q": "app.quit"})  # ranch never touches the global keys
            self.assertEqual(data["layout:ranch"]["cmd-shift-h"], "ranch-hide.toggle")
            self.assertEqual(data["layout:ranch"]["cmd-z"], "ranch-files.undo")
            self.assertEqual(data["mod:ranch-editor"]["alt-z"], "custom")
            self.assertEqual(data["mod:ranch-editor"]["cmd-s"], "ranch-editor.save")

    def test_invalid_file_is_left_intact(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "keys.json"
            target.write_text("broken json")
            with self.assertRaises(json.JSONDecodeError):
                keys.merge(target)
            self.assertEqual(target.read_text(), "broken json")


if __name__ == "__main__":
    unittest.main()

import unittest
from arx.core.tool_manifest import ToolManifest, ToolCatalog

class ManifestTests(unittest.TestCase):
    def test_discovery_is_not_execution(self):
        t=ToolManifest("read",{"required":["path"],"properties":{"path":{"type":"string"}}})
        catalog=ToolCatalog();catalog.register(t)
        self.assertEqual(len(catalog.discover()),1)
        self.assertFalse(catalog.observed)
        for invalid in ({},{"path":3},{"path":"x","extra":1}):
            with self.assertRaises(ValueError): t.validate(invalid)
        t.validate({"path":"x"});catalog.observe("read")
        self.assertIn("read",catalog.observed)

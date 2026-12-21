import tempfile
import unittest
from pathlib import Path
from arx.core.effects import Effects, EffectUnknown

class EffectTests(unittest.TestCase):
    def test_recovery(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"db"
            s=Effects(path)
            self.assertEqual(s.begin("j:s:c","fp"),(True,None))
            s=Effects(path)
            with self.assertRaises(EffectUnknown): s.begin("j:s:c","fp")
            with self.assertRaises(ValueError): s.begin("j:s:c","other",True)
            s.finish("j:s:c","result")
            self.assertEqual(s.begin("j:s:c","fp"),(False,"result"))

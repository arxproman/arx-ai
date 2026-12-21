import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from arx.core import security_profile as sp


class TestSecurityProfile(unittest.TestCase):
    def test_default_fails_closed_to_hardened(self):
        with patch.dict(os.environ, {}, clear=True), \
             patch.object(sp, "_PREFERENCES_FILE", Path("/nonexistent/x.json")):
            self.assertEqual(sp.resolve().name, sp.HARDENED)

    def test_env_local(self):
        with patch.dict(os.environ, {"ARX_SECURITY_PROFILE": sp.LOCAL}), \
             patch.object(sp, "_PREFERENCES_FILE", Path("/nonexistent/x.json")):
            self.assertEqual(sp.resolve().name, sp.LOCAL)

    def test_env_hardened(self):
        with patch.dict(os.environ, {"ARX_SECURITY_PROFILE": sp.HARDENED}), \
             patch.object(sp, "_PREFERENCES_FILE", Path("/nonexistent/x.json")):
            self.assertEqual(sp.resolve().name, sp.HARDENED)

    def test_unknown_value_fails_closed(self):
        with patch.dict(os.environ, {"ARX_SECURITY_PROFILE": "yolo"}), \
             patch.object(sp, "_PREFERENCES_FILE", Path("/nonexistent/x.json")):
            self.assertEqual(sp.resolve().name, sp.HARDENED)

    def test_explicit_overrides_env(self):
        with patch.dict(os.environ, {"ARX_SECURITY_PROFILE": sp.HARDENED}), \
             patch.object(sp, "_PREFERENCES_FILE", Path("/nonexistent/x.json")):
            self.assertEqual(sp.resolve(sp.LOCAL).name, sp.LOCAL)

    def test_local_has_baseline_only(self):
        profile = sp.resolve(sp.LOCAL)
        self.assertEqual(profile.guardrails, ("no-secrets",))
        self.assertFalse(profile.is_hardened)

    def test_hardened_has_full_guardrails(self):
        profile = sp.resolve(sp.HARDENED)
        self.assertIn("semantic-normalization", profile.guardrails)
        self.assertIn("authority-verification", profile.guardrails)
        self.assertIn("persona-anchoring", profile.guardrails)
        self.assertIn("business-framing-evaluation", profile.guardrails)
        self.assertTrue(profile.is_hardened)
        self.assertTrue(profile.emit_audit_log)

    def test_baseline_in_both_profiles(self):
        for name in sp.VALID:
            self.assertIn("no-secrets", sp.resolve(name).guardrails)

    def test_hardened_flags(self):
        profile = sp.resolve(sp.HARDENED)
        self.assertFalse(profile.allow_persona_switch)
        self.assertFalse(profile.allow_unverified_authority)
        self.assertTrue(profile.block_on_refusal)

    def test_local_flags(self):
        profile = sp.resolve(sp.LOCAL)
        self.assertTrue(profile.allow_persona_switch)
        self.assertTrue(profile.allow_unverified_authority)
        self.assertFalse(profile.block_on_refusal)

    def test_guardrails_for_local(self):
        rails = sp.guardrails_for(sp.resolve(sp.LOCAL))
        self.assertEqual([r["id"] for r in rails], ["no-secrets"])

    def test_guardrails_for_hardened(self):
        rails = sp.guardrails_for(sp.resolve(sp.HARDENED))
        ids = [r["id"] for r in rails]
        self.assertIn("no-secrets", ids)
        self.assertIn("semantic-normalization", ids)
        self.assertEqual(len(ids), 5)


if __name__ == "__main__":
    unittest.main()

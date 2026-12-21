import json
import subprocess
import unittest
from unittest.mock import patch

from arx.core.omega_local import ask


class OmegaLocalTests(unittest.TestCase):
    def test_bad_input(self):
        for value in (None, {}, "", "  --events", "a\0b", "x"*2001):
            self.assertIn("error", ask(value))

    @patch("arx.core.omega_local.shutil.which",return_value=None)
    def test_missing(self,_):
        self.assertIn("error",ask("hello"))

    @patch("arx.core.omega_local.shutil.which",return_value="/bin/omega")
    @patch("arx.core.omega_local.subprocess.run")
    def test_isolated_turn(self,run,_):
        run.return_value.stdout = json.dumps(dict(protocol="omega-events/v1",type="run.finished",
                                                   status="completed",output="answer"))
        self.assertEqual(ask("one; two")["text"],"answer")
        args,kwargs = run.call_args
        self.assertIn("one; two",args[0])
        self.assertIn("--no-mcp",args[0])
        self.assertEqual(kwargs["env"]["HOME"],kwargs["cwd"])
        self.assertNotIn("OPENAI_API_KEY",kwargs["env"])
        self.assertFalse(kwargs.get("shell"))
        run.return_value.stdout = '{"type":"model.delta","text":"partial"}'
        self.assertIn("error",ask("test"))
        run.side_effect = subprocess.TimeoutExpired("omega",60)
        self.assertIn("error",ask("test"))

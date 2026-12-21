from unittest import TestCase
from unittest.mock import patch
from subprocess import CompletedProcess
from arx.core.llm_client import OpenCodeBackend


class OpenCodeEvents(TestCase):
    @patch("arx.core.llm_client.subprocess.run")
    def test_partial_error_and_empty_events_are_not_answers(self, run):
        answer = '{"type":"text","part":{"text":"fixture"}}'
        error = '{"type":"error","error":{"status":429,"message":"private"}}'
        for output, code, reason in [(answer + "\n" + error, 0, "rate_limit"),
                                     (error, 1, "rate_limit"), ("", 0, "empty"),
                                     ("private", 0, "invalid"), (answer, 1, "failed")]:
            run.return_value = CompletedProcess([], code, output, "private")
            with self.assertRaisesRegex(ValueError, reason) as caught:
                OpenCodeBackend().chat([])
            self.assertNotIn("private", str(caught.exception))
        run.return_value = CompletedProcess([], 0, answer, "")
        self.assertEqual(OpenCodeBackend().chat([])["content"], "fixture")

import unittest
from arx.core.jobs import Job, JobStatus, TRANSITIONS


class JobTests(unittest.TestCase):
    def test_all_edges(self):
        for source in JobStatus:
            for target in JobStatus:
                job = Job("j", "/workspace", {}, status=source)
                if target in TRANSITIONS[source]:
                    self.assertEqual(job.transition(target).status, target)
                else:
                    with self.assertRaises(ValueError):
                        job.transition(target)

    def test_checkpoint_roundtrip(self):
        job = Job("j", "/workspace", {"task": "test"}).transition(
            JobStatus.RUNNING, actual_model="qwen", provider="ollama",
            checkpoint={"cursor": 2}, allowed_tools=("read",))
        restored = Job.from_json(job.to_json())
        self.assertEqual(restored, job)
        self.assertEqual(restored.checkpoint["cursor"], 2)
        self.assertEqual(restored.actual_model, "qwen")

    def test_identity_cannot_change(self):
        with self.assertRaises(ValueError):
            Job("j", "/workspace", {}).transition(JobStatus.RUNNING, id="other")


if __name__ == "__main__":
    unittest.main()

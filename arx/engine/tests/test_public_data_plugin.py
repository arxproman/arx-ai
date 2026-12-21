"""Tests for the optional public-data MCP plugin (no network)."""
import json
import subprocess
import sys
import unittest
from pathlib import Path

SERVER = Path(__file__).resolve().parents[2] / "plugins" / "public-data" / "server.py"


def call(proc, obj):
    proc.stdin.write(json.dumps(obj) + "\n")
    proc.stdin.flush()
    line = proc.stdout.readline()
    return json.loads(line) if line else {}


class TestPublicDataPlugin(unittest.TestCase):
    def setUp(self):
        self.proc = subprocess.Popen(
            [sys.executable, str(SERVER)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1,
        )

    def tearDown(self):
        self.proc.stdin.close()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()

    def test_initialize(self):
        r = call(self.proc, {"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        self.assertEqual(r["result"]["serverInfo"]["name"], "arx-public-data")

    def test_tools_list(self):
        r = call(self.proc, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        names = [t["name"] for t in r["result"]["tools"]]
        self.assertEqual(names, ["iptv_playlist", "rss_feed", "public_json"])

    def test_parse_m3u(self):
        sys.path.insert(0, str(SERVER.parent))
        import server
        text = '#EXTINF:-1 group-title="News",Test TV\nhttps://example.com/a.m3u8\n'
        rows = server.parse_m3u(text, 5)
        self.assertEqual(rows[0]["name"], "Test TV")
        self.assertEqual(rows[0]["group"], "News")

    def test_ssrf_blocked(self):
        sys.path.insert(0, str(SERVER.parent))
        import server
        with self.assertRaises(ValueError):
            server._safe("https://127.0.0.1/secret")
        with self.assertRaises(ValueError):
            server._safe("http://raw.githubusercontent.com/x")

    def test_unknown_tool(self):
        r = call(self.proc, {"jsonrpc": "2.0", "id": 3, "method": "tools/call",
                             "params": {"name": "nope", "arguments": {}}})
        self.assertIn("error", r)


if __name__ == "__main__":
    unittest.main()

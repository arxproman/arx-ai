import json
import unittest
from unittest.mock import patch, MagicMock
import urllib.error
from arx.core.model_gateway import Gateway
from arx.core.provider_router import ProviderFailure

class GatewayTests(unittest.TestCase):
    def test_observed_model_and_invalid_usage(self):
        from arx.core.provider_router import complete, Provider
        import asyncio
        gateway = Gateway("http://localhost/v1", "alias")
        async def limited(_):
            raise ProviderFailure("rate_limit")
        providers = [Provider("a", "first", frozenset(), limited),
                     Provider("b", "alias", frozenset(), gateway.measured)]
        data = {"model":"observed", "usage":{"prompt_tokens":3,"completion_tokens":2},
                "choices":[{"message":{"content":"ok"}}]}
        with patch("urllib.request.OpenerDirector.open") as urlopen:
            def run():
                urlopen.return_value.__enter__.return_value.read.return_value = json.dumps(data).encode()
                return asyncio.run(complete(providers, [], allowed={"a","b"}))
            result = run()
            self.assertEqual(result["model"], "observed")
            self.assertEqual(result["fallback_reasons"], [("a", "rate_limit")])
            self.assertEqual(result["usage"]["completion_tokens"], 2)
            data["usage"]["prompt_tokens"] = True
            with self.assertRaisesRegex(ProviderFailure, "invalid_response"):
                run()
            data["choices"][0]["finish_reason"] = "content_filter"
            with self.assertRaisesRegex(ProviderFailure, "content"):
                run()

    def test_response_and_errors(self):
        g=Gateway("http://127.0.0.1:20128/v1","local")
        response=MagicMock()
        response.__enter__.return_value.read.return_value=json.dumps({"choices":[{"message":{"content":"ok"}}]}).encode()
        with patch("urllib.request.OpenerDirector.open",return_value=response):
            self.assertEqual(g._request([])["content"],"ok")
        with patch("urllib.request.OpenerDirector.open",side_effect=urllib.error.HTTPError(g.url,429,"",{},None)):
            with self.assertRaises(ProviderFailure) as error: g._request([])
            self.assertEqual(error.exception.kind,"rate_limit")

    def test_budget_blocks_before_call_and_keeps_unverified_hold(self):
        import asyncio
        import tempfile
        from arx.core.budget import Budget, BudgetExceeded
        from arx.core.provider_router import Inference
        with tempfile.TemporaryDirectory() as root:
            budget = Budget(root + "/db")
            budget.create("job", 15)
            gateway = Gateway("http://localhost/v1", "model")
            def run(key, price=1):
                return asyncio.run(gateway.budgeted([], budget=budget, job="job", key=key,
                    prompt_limit=8, max_tokens=2, input_price=price, output_price=1))
            with patch.object(gateway, "_request") as request:
                with self.assertRaises(ProviderFailure):
                    run("unknown", None)
                with self.assertRaises(BudgetExceeded):
                    run("large", 2)
                request.assert_not_called()
                request.return_value = Inference({}, "model", 3, 2)
                run("first")
                request.return_value = Inference({}, "other", 3, 2)
                with self.assertRaisesRegex(ProviderFailure, "unverified_usage"):
                    run("second")
                with self.assertRaises(BudgetExceeded):
                    run("third")
                self.assertEqual(request.call_count, 2)

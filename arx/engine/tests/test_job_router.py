import asyncio
import unittest
from arx.core.provider_router import Provider, ProviderFailure, NoProviderAvailable, complete

class RouterTests(unittest.TestCase):
    def test_fallback_and_refusal(self):
        async def limited(_): raise ProviderFailure("rate_limit")
        async def good(_): return "ok"
        async def refused(_): raise ProviderFailure("content")
        a=Provider("a","one",frozenset(),limited)
        b=Provider("b","two",frozenset(),good)
        self.assertEqual(asyncio.run(complete([a,b],[],allowed={"a","b"}))["model"],"two")
        a.complete=refused
        with self.assertRaises(ProviderFailure):
            asyncio.run(complete([a,b],[],allowed={"a","b"}))
        with self.assertRaises(NoProviderAvailable):
            asyncio.run(complete([b],[],allowed=set()))

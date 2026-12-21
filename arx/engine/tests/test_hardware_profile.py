import unittest
from arx.core.hardware import recommend

class HardwareTests(unittest.TestCase):
    def test_memory_budget(self):
        models=[{"name":"small","memory_bytes":400},{"name":"large","memory_bytes":900}]
        result=recommend(models,{"available_ram_bytes":1000,"gpus":[{"free_bytes":600}]})
        self.assertEqual([x["name"] for x in result],["small"])
        self.assertTrue(result[0]["estimated_gpu_fit"])
        self.assertEqual(recommend(models,{}),[])

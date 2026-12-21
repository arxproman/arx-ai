import tempfile
import unittest
from pathlib import Path
from arx.core.budget import Budget, BudgetExceeded

class BudgetTests(unittest.TestCase):
    def test_reservations_survive_restart(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"db";b=Budget(p);b.create("j",100)
            b.reserve("j","a",80)
            b=Budget(p)
            with self.assertRaises(BudgetExceeded): b.reserve("j","b",30)
            b.settle("a",50)
            b.reserve("j","b",50)
            with self.assertRaises(ValueError): b.settle("a",50)

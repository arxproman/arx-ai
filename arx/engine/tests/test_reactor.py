"""Tests for the unified engineering reactor (single entry point for all
engineering math/physics tools)."""
import unittest
from arx.tools.reactor import run_tool, list_tools


class TestReactor(unittest.TestCase):
    def test_list_tools_nonempty(self):
        tools = list_tools()
        self.assertIsInstance(tools, list)
        self.assertGreater(len(tools), 0)

    def test_bohr_energy(self):
        r = run_tool("bohr_energy", {"z": 1, "n": 1})
        self.assertEqual(r["z"], 1)
        self.assertAlmostEqual(r["energy_eV"], -13.605693, places=4)
        self.assertEqual(r["model"], "hydrogen-like Bohr")

    def test_de_broglie(self):
        r = run_tool("de_broglie", {"mass_kg": 9.1093837e-31, "velocity": 2.2e6})
        self.assertAlmostEqual(r["lambda_nm"], 0.3306315956568849, places=4)
        self.assertEqual(r["model"], "λ = h/(mv), non-relativistic")

    def test_particle_in_box(self):
        r = run_tool("particle_in_box", {"n": 1, "length_nm": 1.0})
        self.assertAlmostEqual(r["energy_eV"], 0.37603, places=4)

    def test_kinematics(self):
        r = run_tool("kinematics", {"u": 0, "a": 9.81, "t": 2})
        self.assertAlmostEqual(r["v"], 19.62, places=2)
        self.assertAlmostEqual(r["s"], 19.62, places=2)

    def test_projectile(self):
        r = run_tool("projectile", {"v0": 10, "angle_deg": 45})
        self.assertAlmostEqual(r["range_m"], 10.197162129779283, places=3)
        self.assertAlmostEqual(r["flight_s"], 1.4420964981651176, places=4)

    def test_ideal_gas(self):
        r = run_tool("ideal_gas", {"P_Pa": 101325, "V_m3": 1, "n_mol": None, "T_K": 273.15})
        self.assertIsInstance(r["n_mol"], float)
        self.assertEqual(r["model"], "ideal gas PV = nRT")

    def test_solve_quadratic(self):
        r = run_tool("solve_quadratic", {"a": 1, "b": -3, "c": 2})
        self.assertEqual(sorted(r["roots"]), [1.0, 2.0])

    def test_prime_factor(self):
        r = run_tool("prime_factor", {"n": 60})
        self.assertEqual(r["factors"], [2, 2, 3, 5])

    def test_gcd_lcm(self):
        r = run_tool("gcd_lcm", {"a": 12, "b": 18})
        self.assertEqual(r["gcd"], 6)
        self.assertEqual(r["lcm"], 36)

    def test_logic_truth(self):
        r = run_tool("logic_truth", {"gate": "xor", "a": 1, "b": 0})
        self.assertEqual(r["truth_table"][1]["out"], 1)

    def test_uncertainty(self):
        r = run_tool("uncertainty", {"dx_nm": 1.0})
        self.assertIsInstance(r["electron_delta_v_min_m_s"], float)

    def test_radioactive_decay(self):
        r = run_tool("radioactive_decay", {"n0": 1000, "half_life_s": 10, "t_s": 30})
        self.assertAlmostEqual(r["remaining"], 125.0)

    def test_binding_energy(self):
        r = run_tool("binding_energy", {"mass_defect_u": 0.03038})
        self.assertGreater(r["binding_MeV"], 0)

    def test_unknown_tool_raises(self):
        with self.assertRaises(KeyError):
            run_tool("not_a_real_tool", {})


if __name__ == "__main__":
    unittest.main()

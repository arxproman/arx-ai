"""Meaningful-case checks for the science/engineering tools."""

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from arx.tools.science import (  # noqa: E402
    binding_energy, bohr_energy, de_broglie, element_lookup, gcd_lcm,
    ideal_gas, kinematics, logic_truth, particle_in_box, prime_factor,
    projectile, radioactive_decay, solve_quadratic, uncertainty,
)

fails = []


def check(name, cond, detail=""):
    print(("PASS" if cond else "FAIL"), name, detail)
    if not cond:
        fails.append(name)


# chemistry -> quantum
check("H config 1s1", element_lookup({"z": 1})["electron_configuration_aufbau"] == "1s1")
check("Fe config", element_lookup({"symbol": "Fe"})["electron_configuration_aufbau"].startswith("1s2 2s2 2p6"))
check("118 elements", element_lookup({"z": 118})["symbol"] == "Og")
check("Bohr H ground = -13.6057 eV", abs(bohr_energy({"z": 1, "n": 1})["energy_eV"] + 13.605693) < 1e-4)
check("Bohr He+ n=2 = -13.6 eV", abs(bohr_energy({"z": 2, "n": 2})["energy_eV"] + 13.605693) < 1e-4)
check("de Broglie electron 1e6 m/s ~ 0.729 nm", abs(de_broglie({"velocity": 1e6})["lambda_nm"] - 0.729) < 0.01)
check("box energy positive", particle_in_box({"n": 1, "length_nm": 1})["energy_eV"] > 0)
check("uncertainty scales", uncertainty({"dx_nm": 0.5})["delta_p_min_kgm_s"] > uncertainty({"dx_nm": 1.0})["delta_p_min_kgm_s"])
check("Bohr joule precision", math.isclose(bohr_energy({"z":1,"n":1})["energy_J"], -2.1798723e-18, rel_tol=1e-6))
check("Binding joule precision", math.isclose(binding_energy({"mass_defect_u":0.03038})["binding_J"], 4.534e-12, rel_tol=0.001))
# nuclear physics: He-4 mass defect 0.03038 u -> ~28.3 MeV
be = binding_energy({"mass_defect_u": 0.03038})
check("He-4 binding ~28.3 MeV", abs(be["binding_MeV"] - 28.3) < 0.3, f"{be['binding_MeV']} MeV")
check("half-life: 2 half-lives -> 25%", radioactive_decay({"n0": 100, "half_life_s": 10, "t_s": 20})["remaining_pct"] == 25.0)

# classical physics
check("kinematics v = u+at", kinematics({"u": 2, "a": 3, "t": 4})["v"] == 14)
check("kinematics s", kinematics({"u": 2, "a": 3, "t": 4})["s"] == 32)
check("projectile 45 deg range ~ v²/g", abs(projectile({"v0": 10, "angle_deg": 45})["range_m"] - 100 / 9.80665) < 1e-6)
g = ideal_gas({"n_mol": 1, "T_K": 273.15, "V_m3": 0.022414})
check("ideal gas ~1 atm", abs(g["P_Pa"] - 101325) < 500, f"{g['P_Pa']:.0f} Pa")

# math / algorithms
roots = solve_quadratic({"a": 1, "b": -3, "c": 2})["roots"]
check("quadratic roots 1,2", sorted(roots) == [1.0, 2.0])
check("quadratic complex", solve_quadratic({"a": 1, "b": 0, "c": 1})["discriminant"] == -4)
f = prime_factor({"n": 3600})
check("factor 3600", f["factors"] == [2, 2, 2, 2, 3, 3, 5, 5] and not f["is_prime"])
check("97 is prime", prime_factor({"n": 97})["is_prime"])
check("gcd/lcm 12,18", gcd_lcm({"a": 12, "b": 18})["gcd"] == 6 and gcd_lcm({"a": 12, "b": 18})["lcm"] == 36)

# computer engineering
x = logic_truth({"gate": "xor"})["truth_table"]
check("xor truth table", [r["out"] for r in x] == [0, 1, 1, 0])
check("nand truth table", [r["out"] for r in logic_truth({"gate": "nand"})["truth_table"]] == [1, 1, 1, 0])

print("\n%d failed" % len(fails))
if __name__ == "__main__":
    sys.exit(1 if fails else 0)
if fails:
    raise AssertionError(fails)

# Reactor reactor — unified engineering math/physics engine

Single entry point for all exact engineering computations:

- chemistry: element_lookup, bohr_energy, binding_energy, radioactive_decay, ideal_gas
- physics: de_broglie, particle_in_box, uncertainty, kinematics, projectile, binding_energy, radioactive_decay
- mathematics: solve_quadratic, prime_factor, gcd_lcm, logic_truth
- quant: de_broglie, particle_in_box, uncertainty, binding_energy, radioactive_decay (all quantum-native formulas)
- optional market stack (requires analysis stack): market_analysis, market_prediction, prediction_benchmark

## Usage

```python
from arx.tools.reactor import run_tool, list_tools

print(run_tool("bohr_energy", {"z": 1, "n": 1}))
# {'model': 'hydrogen-like Bohr', 'z': 1, 'n': 1, 'energy_eV': -13.605693, ...}

print(run_tool("kinematics", {"u": 0, "a": 9.81, "t": 2}))
# {'v': 19.62, 's': 19.62, ...}
```

Run optional market tools only when `engine/arx/tools/analysis.py` imports cleanly.
All results carry a `model`/`source` label with their mathematical model and limits —
no fake data, no invented measurements.

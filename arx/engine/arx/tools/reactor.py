"""Reactor reactor: unified engineering math/physics reactor.

Single entry point for all exact engineering computations:
  chemistry   - element, bohr_energy, binding_energy, radioactive_decay, ideal_gas
  physics     - de_broglie, particle_in_box, uncertainty, kinematics, projectile,
                binding_energy, radioactive_decay
  mathematics - solve_quadratic, prime_factor, gcd_lcm, logic_truth
  quant       - de_broglie, particle_in_box, uncertainty, binding_energy,
                radioactive_decay (all quantum-native formulas)

All math computed locally from physical constants; results carry model/limits
labels — no fake data, no invented measurements.
"""

from __future__ import annotations

from .science import (
    element_lookup,
    bohr_energy,
    de_broglie,
    particle_in_box,
    uncertainty,
    binding_energy,
    radioactive_decay,
    kinematics,
    projectile,
    ideal_gas,
    solve_quadratic,
    prime_factor,
    gcd_lcm,
    logic_truth,
)

# Import trade/analysis helpers only when requested so this module imports
# cleanly even if the optional analysis stack is absent.
try:  # pragma: no cover - optional market stack
    from .analysis import market_analysis, market_prediction, prediction_benchmark

    _ANALYSIS_OK = True
except Exception:  # pragma: no cover - optional market stack
    _ANALYSIS_OK = False

SCIENCE_TOOLS = {
    "element_lookup",
    "bohr_energy",
    "de_broglie",
    "particle_in_box",
    "uncertainty",
    "binding_energy",
    "radioactive_decay",
    "kinematics",
    "projectile",
    "ideal_gas",
    "solve_quadratic",
    "prime_factor",
    "gcd_lcm",
    "logic_truth",
}


def run_tool(name: str, args: dict) -> dict:
    """Unified dispatcher for every reactor tool.

    Parameters
    ----------
    name : str
        Exact tool name (see `list_tools()`).
    args : dict
        Tool-specific keyword arguments.

    Returns
    -------
    dict
        Tool result with a ``model`` / ``source`` key describing provenance.
    """
    if name == "element_lookup":
        return element_lookup(args)
    if name == "bohr_energy":
        return bohr_energy(args)
    if name == "de_broglie":
        return de_broglie(args)
    if name == "particle_in_box":
        return particle_in_box(args)
    if name == "uncertainty":
        return uncertainty(args)
    if name == "binding_energy":
        return binding_energy(args)
    if name == "radioactive_decay":
        return radioactive_decay(args)
    if name == "kinematics":
        return kinematics(args)
    if name == "projectile":
        return projectile(args)
    if name == "ideal_gas":
        return ideal_gas(args)
    if name == "solve_quadratic":
        return solve_quadratic(args)
    if name == "prime_factor":
        return prime_factor(args)
    if name == "gcd_lcm":
        return gcd_lcm(args)
    if name == "logic_truth":
        return logic_truth(args)
    if name == "market_analysis":
        if not _ANALYSIS_OK:
            raise RuntimeError("analysis stack not available")
        return market_analysis(args)
    if name == "market_prediction":
        if not _ANALYSIS_OK:
            raise RuntimeError("analysis stack not available")
        return market_prediction(args)
    if name == "prediction_benchmark":
        if not _ANALYSIS_OK:
            raise RuntimeError("analysis stack not available")
        return prediction_benchmark(args)
    raise KeyError(f"unknown reactor tool: {name}")


def list_tools() -> list[str]:
    """Return all available tool names in reactor order."""
    tools = list(SCIENCE_TOOLS)
    if _ANALYSIS_OK:
        tools += ["market_analysis", "market_prediction", "prediction_benchmark"]
    return tools

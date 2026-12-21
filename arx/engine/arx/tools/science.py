"""Science & engineering tools: chemistry → quantum, physics → nuclear,
math and computer-engineering primitives. All values computed locally from
physical constants; results are labeled with model/limits (no fake data).
"""

import math

try:
    from .registry import Tool
except ImportError:  # flat import fallback
    from arx.tools.registry import Tool

C = 299_792_458.0            # m/s
H = 6.62607015e-34           # J·s
HBAR = H / (2 * math.pi)
KB = 1.380649e-23
NA = 6.02214076e23
E_CHARGE = 1.602176634e-19
M_E = 9.1093837015e-31
M_P = 1.67262192369e-27
U_AMU = 1.66053906660e-27
EV = E_CHARGE

SYMBOLS = (
    "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn "
    "Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce "
    "Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn "
    "Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl "
    "Mc Lv Ts Og"
).split()
NAMES = {
    1:"Hydrogen",2:"Helium",3:"Lithium",4:"Beryllium",5:"Boron",6:"Carbon",7:"Nitrogen",
    8:"Oxygen",9:"Fluorine",10:"Neon",11:"Sodium",12:"Magnesium",13:"Aluminium",14:"Silicon",
    15:"Phosphorus",16:"Sulfur",17:"Chlorine",18:"Argon",19:"Potassium",20:"Calcium",
    26:"Iron",29:"Copper",47:"Silver",79:"Gold",82:"Lead",92:"Uranium",
}
ORBITALS = [(1,0,2),(2,0,2),(2,1,6),(3,0,2),(3,1,6),(4,0,2),(3,2,10),(4,1,6),
            (5,0,2),(4,2,10),(5,1,6),(6,0,2),(4,3,14),(5,2,10),(6,1,6),(7,0,2),
            (5,3,14),(6,2,10),(7,1,6)]
ORB_NAMES = {0:"s",1:"p",2:"d",3:"f"}


def _schema(properties: dict, required: list) -> dict:
    return {"type": "object", "properties": properties, "required": required}


def electron_config(z: int) -> str:
    left = z
    parts = []
    for n, l, cap in ORBITALS:
        if left <= 0:
            break
        take = min(left, cap)
        parts.append(f"{n}{ORB_NAMES[l]}{take}")
        left -= take
    return " ".join(parts)


def element_lookup(args: dict) -> dict:
    key = args.get("z")
    if key is None:
        sym = str(args.get("symbol") or "").capitalize()
        if sym not in SYMBOLS:
            return {"error": f"unknown symbol {sym!r}"}
        z = SYMBOLS.index(sym) + 1
    else:
        z = int(key)
    if not 1 <= z <= 118:
        return {"error": "Z must be 1..118"}
    sym = SYMBOLS[z - 1]
    return {
        "z": z, "symbol": sym, "name": NAMES.get(z, sym),
        "electron_configuration_aufbau": electron_config(z),
        "note": "Aufbau filling approximation; known exceptions (Cr, Cu, ...) exist — computed, not measured",
    }


def bohr_energy(args: dict) -> dict:
    z = float(args.get("z") or 1)
    n = float(args.get("n") or 1)
    if n < 1 or z < 1:
        return {"error": "z>=1 and n>=1 required"}
    e_ev = -13.605693 * z * z / (n * n)
    return {"model": "hydrogen-like Bohr", "z": z, "n": n,
            "energy_eV": round(e_ev, 6), "energy_J": e_ev * EV,
            "note": "exact only for one-electron systems (H, He+, Li2+)"}


def de_broglie(args: dict) -> dict:
    m = float(args.get("mass_kg") or M_E)
    v = float(args.get("velocity") or 1e6)
    if m <= 0 or v <= 0:
        return {"error": "positive mass and velocity required"}
    lam = H / (m * v)
    return {"lambda_m": lam, "lambda_nm": lam * 1e9, "model": "λ = h/(mv), non-relativistic"}


def particle_in_box(args: dict) -> dict:
    n = int(args.get("n") or 1)
    l_nm = float(args.get("length_nm") or 1.0)
    if n < 1 or l_nm <= 0:
        return {"error": "n>=1 and length_nm>0 required"}
    mass = M_E if str(args.get("particle") or "electron") == "electron" else M_P
    e_j = n * n * H * H / (8 * mass * (l_nm * 1e-9) ** 2)
    return {"n": n, "length_nm": l_nm, "energy_eV": round(e_j / EV, 6),
            "model": "1D infinite square well (non-relativistic)"}


def uncertainty(args: dict) -> dict:
    dx = float(args.get("dx_nm") or 1.0) * 1e-9
    if dx <= 0:
        return {"error": "dx_nm>0 required"}
    dp = HBAR / (2 * dx)
    dv = dp / M_E
    return {"delta_x_nm": dx * 1e9, "delta_p_min_kgm_s": dp,
            "electron_delta_v_min_m_s": dv, "model": "Heisenberg ΔxΔp ≥ ħ/2"}


def binding_energy(args: dict) -> dict:
    dm = float(args.get("mass_defect_u") or 0.0)
    if dm <= 0:
        return {"error": "positive mass_defect_u required"}
    mev = dm * 931.49410242
    return {"mass_defect_u": dm, "binding_MeV": round(mev, 5),
            "binding_J": dm * U_AMU * C * C,
            "note": "E = Δm·c²; 1 u = 931.494 MeV (He-4 defect ≈ 0.03038 u → ~28.3 MeV)"}


def radioactive_decay(args: dict) -> dict:
    n0 = float(args.get("n0", 100.0))
    half = float(args.get("half_life_s") or 1.0)
    t = float(args.get("t_s") or 0.0)
    if half <= 0 or n0 < 0 or t < 0:
        return {"error": "half_life_s>0, n0>=0, t_s>=0 required"}
    left = n0 * 0.5 ** (t / half)
    return {"n0": n0, "half_life_s": half, "t_s": t, "remaining": left,
            "remaining_pct": round(100 * left / n0, 4) if n0 else 0,
            "model": "N = N0·(1/2)^(t/t½)"}


def kinematics(args: dict) -> dict:
    u = float(args.get("u") or 0)
    a = float(args.get("a") or 0)
    t = float(args.get("t") or 0)
    return {"v": u + a * t, "s": u * t + 0.5 * a * t * t,
            "v_squared": u * u + 2 * a * float(args.get("s", u * t + 0.5 * a * t * t)),
            "model": "constant acceleration"}


def projectile(args: dict) -> dict:
    v = float(args.get("v0", 10))
    ang = math.radians(float(args.get("angle_deg", 45)))
    g = float(args.get("g") or 9.80665)
    vx, vy = v * math.cos(ang), v * math.sin(ang)
    flight = 2 * vy / g if g > 0 and vy > 0 else 0
    return {"vx": vx, "vy": vy, "range_m": vx * flight,
            "max_height_m": vy * vy / (2 * g) if g > 0 else 0,
            "flight_s": flight, "model": "vacuum, flat ground"}


def ideal_gas(args: dict) -> dict:
    p, v, n, t = (args.get(k) for k in ("P_Pa", "V_m3", "n_mol", "T_K"))
    if sum(x is None for x in (p, v, n, t)) != 1:
        return {"error": "provide exactly three of P_Pa,V_m3,n_mol,T_K"}
    if t is None:
        t = float(p) * float(v) / (float(n) * 8.314462618)
    elif p is None:
        p = float(n) * 8.314462618 * float(t) / float(v)
    elif v is None:
        v = float(n) * 8.314462618 * float(t) / float(p)
    else:
        n = float(p) * float(v) / (8.314462618 * float(t))
    return {"P_Pa": p, "V_m3": v, "n_mol": n, "T_K": t, "R": 8.314462618,
            "model": "ideal gas PV = nRT"}


def solve_quadratic(args: dict) -> dict:
    a, b, c = (float(args.get(k) or 0) for k in ("a", "b", "c"))
    if a == 0:
        return {"error": "a must be non-zero"}
    d = b * b - 4 * a * c
    if d < 0:
        return {"discriminant": d, "roots": [(-b + 1j * math.sqrt(-d)) / (2 * a),
                                           (-b - 1j * math.sqrt(-d)) / (2 * a)],
                "note": "complex roots"}
    return {"discriminant": d,
            "roots": [(-b + math.sqrt(d)) / (2 * a), (-b - math.sqrt(d)) / (2 * a)]}


def prime_factor(args: dict) -> dict:
    n = int(args.get("n") or 0)
    if n < 2:
        return {"error": "n>=2 required"}
    original, factors, d = n, [], 2
    while d * d <= n:
        while n % d == 0:
            factors.append(d)
            n //= d
        d += 1 if d == 2 else 2
    if n > 1:
        factors.append(n)
    return {"n": original, "is_prime": len(factors) == 1,
            "factors": factors, "model": "trial division"}


def gcd_lcm(args: dict) -> dict:
    a, b = int(args.get("a") or 0), int(args.get("b") or 0)
    if a <= 0 or b <= 0:
        return {"error": "positive integers required"}
    return {"a": a, "b": b, "gcd": math.gcd(a, b), "lcm": a * b // math.gcd(a, b)}


def logic_truth(args: dict) -> dict:
    gate = str(args.get("gate") or "xor").lower()
    table = {
        "and": lambda x, y: x and y, "or": lambda x, y: x or y,
        "xor": lambda x, y: x != y, "nand": lambda x, y: not (x and y),
        "nor": lambda x, y: not (x or y), "xnor": lambda x, y: x == y,
    }
    if gate not in table:
        return {"error": f"gate must be one of {list(table)}"}
    rows = [{"a": x, "b": y, "out": int(table[gate](bool(x), bool(y)))}
            for x in (0, 1) for y in (0, 1)]
    return {"gate": gate, "truth_table": rows, "model": "boolean algebra"}



def react(args: dict) -> dict:
    """Unified reactor dispatcher: pass {"tool":"bohr_energy","args":{...}}."""
    name = args.get("tool")
    inner = args.get("args") or {}
    if not name:
        return {"error": "tool name required"}
    # Delegate to the existing per-tool functions.
    table = {
        "element_lookup": element_lookup, "bohr_energy": bohr_energy,
        "de_broglie": de_broglie, "particle_in_box": particle_in_box,
        "uncertainty": uncertainty, "binding_energy": binding_energy,
        "radioactive_decay": radioactive_decay, "kinematics": kinematics,
        "projectile": projectile, "ideal_gas": ideal_gas,
        "solve_quadratic": solve_quadratic, "prime_factor": prime_factor,
        "gcd_lcm": gcd_lcm, "logic_truth": logic_truth,
    }
    fn = table.get(name)
    if not fn:
        return {"error": f"unknown reactor tool: {name}", "available": sorted(table)}
    return fn(inner)


def get_science_tools():
    specs = [
        ("element_lookup", "Periodic table 1..118 with computed Aufbau electron configuration", {"z": "integer", "symbol": "string"}, []),
        ("bohr_energy", "Hydrogen-like Bohr energy level for z,n (eV and J)", {"z": "number", "n": "number"}, []),
        ("de_broglie", "de Broglie wavelength h/(mv)", {"mass_kg": "number", "velocity": "number"}, []),
        ("particle_in_box", "1D infinite square-well energy level", {"n": "integer", "length_nm": "number", "particle": "string"}, []),
        ("uncertainty", "Heisenberg minimum momentum/velocity uncertainty for a position spread", {"dx_nm": "number"}, []),
        ("binding_energy", "Nuclear binding energy E=Δm·c² from a mass defect in u", {"mass_defect_u": "number"}, []),
        ("radioactive_decay", "Half-life decay remaining amount", {"n0": "number", "half_life_s": "number", "t_s": "number"}, []),
        ("kinematics", "Constant-acceleration motion (v, s, v²)", {"u": "number", "a": "number", "t": "number", "s": "number"}, []),
        ("projectile", "Vacuum projectile range, height, flight time", {"v0": "number", "angle_deg": "number", "g": "number"}, []),
        ("ideal_gas", "Solve PV=nRT for the one missing variable", {"P_Pa": "number", "V_m3": "number", "n_mol": "number", "T_K": "number"}, []),
        ("solve_quadratic", "Real or complex roots of ax²+bx+c", {"a": "number", "b": "number", "c": "number"}, ["a"]),
        ("prime_factor", "Prime factorization and primality by trial division", {"n": "integer"}, ["n"]),
        ("gcd_lcm", "GCD and LCM of two positive integers", {"a": "integer", "b": "integer"}, ["a", "b"]),
        ("logic_truth", "Truth table for and/or/xor/nand/nor/xnor gates", {"gate": "string"}, []),
        ("react", "Unified engineering/physics/math reactor: pass tool name and args to run any reactor computation", {"tool": "string", "args": "object"}, ["tool"]),
    ]
    fns = {
        "element_lookup": element_lookup, "bohr_energy": bohr_energy,
        "de_broglie": de_broglie, "particle_in_box": particle_in_box,
        "uncertainty": uncertainty, "binding_energy": binding_energy,
        "radioactive_decay": radioactive_decay, "kinematics": kinematics,
        "projectile": projectile, "ideal_gas": ideal_gas,
        "solve_quadratic": solve_quadratic, "prime_factor": prime_factor,
        "gcd_lcm": gcd_lcm, "logic_truth": logic_truth, "react": react,
    }
    return [Tool(name=n, description=d, parameters=_schema({k: {"type": t} for k, t in p.items()}, r),
                 safe=True, run=fns[n]) for n, d, p, r in specs]


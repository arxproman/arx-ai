"""Validate tool metadata before exposing it to a model."""
from dataclasses import dataclass


@dataclass(frozen=True)
class ToolManifest:
    name: str
    schema: dict
    idempotent: bool = False
    approval_required: bool = True
    license_ref: str = ""

    def validate(self, args):
        if not isinstance(args, dict):
            raise ValueError("Arguments must be an object")
        for key in self.schema.get("required", []):
            if key not in args:
                raise ValueError(f"Missing argument: {key}")
        props = self.schema.get("properties", {})
        types = {"string": str, "integer": int, "number": (int, float),
                 "boolean": bool, "object": dict, "array": list}
        for key, value in args.items():
            if key not in props:
                raise ValueError(f"Unknown argument: {key}")
            expected = types.get(props[key].get("type"))
            if expected and (not isinstance(value, expected) or
                             isinstance(value, bool) and props[key].get("type") in ("integer", "number")):
                raise ValueError(f"Invalid argument: {key}")


class ToolCatalog:
    def __init__(self):
        self.entries = {}
        self.observed = set()

    def register(self, manifest):
        if manifest.name in self.entries:
            raise ValueError("Duplicate tool")
        self.entries[manifest.name] = manifest

    def discover(self):
        return list(self.entries.values())

    def observe(self, name):
        if name not in self.entries:
            raise KeyError(name)
        self.observed.add(name)

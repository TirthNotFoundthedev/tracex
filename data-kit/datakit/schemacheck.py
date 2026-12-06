"""Stdlib validator for the subset of JSON Schema that `schema/*.json` uses.

The scorer reads two hand-written documents; checking them against the published schemas keeps
the runtime contract and the schema files from drifting apart. Violations are reported with a
path such as `entities[3].mentions`.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

SCHEMA_DIR = Path(__file__).resolve().parent.parent / "schema"

_TYPES: dict[str, Any] = {
    "object": dict,
    "array": list,
    "string": str,
}


def load_schema(name: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((SCHEMA_DIR / name).read_text("utf-8"))
    return data


def _type_ok(kind: str, value: Any) -> bool:
    if kind == "null":
        return value is None
    if kind == "boolean":
        return isinstance(value, bool)
    if kind == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if kind == "number":
        return (
            isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)
        )
    return isinstance(value, _TYPES[kind])


def errors(value: Any, schema: dict[str, Any], root: dict[str, Any], path: str) -> list[str]:
    """Every violation of `schema` by `value`, as `path: message` strings."""
    if "$ref" in schema:
        node: Any = root
        for part in schema["$ref"].removeprefix("#/").split("/"):
            node = node[part]
        return errors(value, node, root, path)
    out: list[str] = []
    if "const" in schema and value != schema["const"]:
        return [f"{path}: must be {schema['const']!r}"]
    if "enum" in schema and value not in schema["enum"]:
        return [f"{path}: must be one of {schema['enum']!r}"]
    if "oneOf" in schema:
        if sum(1 for option in schema["oneOf"] if not errors(value, option, root, path)) != 1:
            return [f"{path}: does not match the contract"]
        return []
    kinds = schema.get("type", [])
    kinds = [kinds] if isinstance(kinds, str) else kinds
    if kinds and not any(_type_ok(kind, value) for kind in kinds):
        return [f"{path}: must be {' or '.join(kinds)}"]
    if isinstance(value, str):
        if "minLength" in schema and len(value) < schema["minLength"]:
            out.append(f"{path}: must not be empty")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            out.append(f"{path}: {value!r} has the wrong format")
    is_number = isinstance(value, int | float) and not isinstance(value, bool)
    if is_number and "minimum" in schema and value < schema["minimum"]:
        out.append(f"{path}: must be at least {schema['minimum']}")
    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            out.append(f"{path}: needs at least {schema['minItems']} item(s)")
        if "items" in schema:
            for position, item in enumerate(value):
                out.extend(errors(item, schema["items"], root, f"{path}[{position}]"))
    if isinstance(value, dict):
        props = schema.get("properties", {})
        out.extend(f"{path}: missing {k}" for k in schema.get("required", []) if k not in value)
        extra = schema.get("additionalProperties", True)
        for key, item in value.items():
            where = f"{path}.{key}" if path else key
            if key in props:
                out.extend(errors(item, props[key], root, where))
            elif extra is False:
                out.append(f"{where}: not part of the contract")
            elif isinstance(extra, dict):
                out.extend(errors(item, extra, root, where))
    for clause in schema.get("allOf", []):
        condition, then = clause.get("if"), clause.get("then")
        if condition is not None and then is not None and not errors(value, condition, root, path):
            out.extend(errors(value, then, root, path))
    return out

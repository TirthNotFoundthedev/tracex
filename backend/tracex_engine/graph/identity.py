"""An entity id names the same thing for as long as its case exists (docs/specs/engine-graph.md)."""

from collections.abc import Mapping

from tracex_engine.graph.model import CaseGraph


class EntityIdConflict(ValueError):
    """A write would move a published mention to another entity, or change what an id names.

    Entities are never merged or split in place. A change like that needs an audited
    replacement, which does not exist yet, so the write is refused.
    """


class PublishedIds:
    """What a case already published: who owns each mention, and what each id names."""

    def __init__(self, owner: Mapping[str, str], names: Mapping[str, tuple[str, str]]) -> None:
        self.owner = dict(owner)  # mention id -> entity id
        self.names = dict(names)  # entity id -> (type, normalized)

    @classmethod
    def of(cls, graph: CaseGraph) -> "PublishedIds":
        return cls(
            {m.mention_id: m.entity_id for m in graph.mentions},
            {e.entity_id: (e.type.value, e.normalized) for e in graph.entities},
        )

    def check_append(self, graph: CaseGraph) -> None:
        """Raise `EntityIdConflict` unless `graph` only adds to what was published."""
        owner = {m.mention_id: m.entity_id for m in graph.mentions}
        for mention_id, entity_id in self.owner.items():
            if owner.get(mention_id) != entity_id:
                raise EntityIdConflict(
                    f"{graph.case_id}: mention {mention_id} of {entity_id} would move"
                )
        names = {e.entity_id: (e.type.value, e.normalized) for e in graph.entities}
        for entity_id, name in self.names.items():
            if names.get(entity_id) != name:
                raise EntityIdConflict(f"{graph.case_id}: {entity_id} would name another entity")

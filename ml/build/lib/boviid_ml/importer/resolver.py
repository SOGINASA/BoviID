"""Candidate resolution by identifiers and evidenced lifetime; never merges animals."""

import re
from collections import defaultdict
from dataclasses import dataclass, field

from .normalize import key, normalize_tag
from .reader import SourceRow


@dataclass
class PreparedRecord:
    id: str
    source: SourceRow
    data: dict
    issues: list
    changes: list


@dataclass
class Match:
    candidates: list[str] = field(default_factory=list)
    linked: str | None = None
    method: str | None = None
    code: str | None = None
    message: str | None = None
    reasons: list[str] = field(default_factory=list)


class Resolver:
    def __init__(self, registry: list[PreparedRecord], disposals: list[PreparedRecord]):
        self.registry = {r.id: r for r in registry}
        self.inventory, self.tags, self.names = (defaultdict(set) for _ in range(3))
        for r in registry:
            for index, value in ((self.inventory, r.data.get("inventory")),
                                 (self.tags, r.data.get("inzh")), (self.names, key(r.data.get("name")))):
                if value:
                    index[value].add(r.id)
        # Only independently identifiable, valid disposal rows can bound a life.
        # A reused inventory number cannot prove its own last day.
        dates = defaultdict(set)
        self.disposal_conflicts = set()
        for r in disposals:
            if r.issues or not r.data.get("event_date"):
                continue
            tag_value, inv = r.data.get("inzh"), r.data.get("inventory")
            candidates = self.tags.get(tag_value, set()) if tag_value else self.inventory.get(inv, set())
            if len(candidates) != 1:
                continue
            candidate = next(iter(candidates))
            if inv and candidate not in self.inventory.get(inv, set()):
                continue
            birth = self.registry[candidate].data.get("birth_date")
            arrival = self.registry[candidate].data.get("arrival_date")
            day = r.data["event_date"]
            if not birth or day < birth or (arrival and day < arrival):
                continue
            dates[candidate].add(day)
        self.ends = {}
        for candidate, days in dates.items():
            if len(days) == 1:
                self.ends[candidate] = next(iter(days))
            else:
                self.disposal_conflicts.add(candidate)

    def compatible(self, candidate, day):
        data = self.registry[candidate].data
        return not ((data.get("birth_date") and day < data["birth_date"])
                    or (data.get("arrival_date") and day < data["arrival_date"])
                    or (candidate in self.ends and day > self.ends[candidate]))

    def resolve(self, r: PreparedRecord):
        data = r.data
        inv, inzh, name = data.get("inventory"), data.get("inzh"), None
        name_only, mixed = False, False
        if r.source.sheet == "Ветжурнал":
            raw = data.get("animal_raw") or ""
            if raw.isdigit():
                inv = raw
            else:
                match = re.fullmatch(r"([0-9]+)\s+(.+)", raw)
                if match:
                    inv, name, mixed = match[1], key(match[2]), True
                elif normalize_tag(raw) in self.tags:
                    inzh = normalize_tag(raw)
                else:
                    name, name_only = key(raw), True

        inv_candidates, tag_candidates = self.inventory.get(inv, set()), self.tags.get(inzh, set())
        if inv and inzh:
            pool = inv_candidates | tag_candidates
            if not inv_candidates or not tag_candidates or not (inv_candidates & tag_candidates):
                return Match(sorted(pool), code="identifier_disagreement",
                             message="ИНЖ и инвентарный номер не подтверждают одну запись реестра")
            pool = inv_candidates & tag_candidates
        elif inv:
            pool = inv_candidates
        elif inzh:
            pool = tag_candidates
        elif name:
            pool = self.names.get(name, set())
        else:
            return Match(code="missing_animal_reference", message="Не указан идентификатор животного")
        if not pool:
            return Match(code="unmatched_animal", message="Животное не найдено по указанным идентификаторам")
        day = data.get("event_date")
        if not day:
            return Match(sorted(pool), code="matching_date_required", message="Для сопоставления нужна проверенная дата события")
        eligible = {candidate for candidate in pool if self.compatible(candidate, day)}
        if not eligible:
            return Match(sorted(pool), code="outside_lifetime", message="Дата события не согласуется с жизнью найденных животных")
        if mixed:
            # An explicit name is independent evidence; do not silently discard it.
            agreeing = {candidate for candidate in eligible if key(self.registry[candidate].data.get("name")) == name}
            if not agreeing:
                return Match(sorted(eligible), code="mixed_name_disagreement",
                             message="Номер найден, но указанная рядом кличка не подтверждена")
            eligible = agreeing
        if len(eligible) > 1:
            return Match(sorted(eligible), code="ambiguous_animal", message="Подходят несколько записей реестра")
        candidate = next(iter(eligible))
        if name_only:
            return Match([candidate], code="name_requires_review", message="Сопоставление только по кличке требует подтверждения")
        if any(i[0] != "inventory_reused" for i in self.registry[candidate].issues):
            return Match([candidate], code="registry_requires_review", message="Сначала требуется проверка записи реестра")
        if candidate in self.disposal_conflicts:
            return Match([candidate], code="conflicting_disposals", message="У животного противоречивые даты выбытия")
        reasons = ["Совпадение идентификатора", "Дата согласуется с рождением, поступлением и известным выбытием"]
        if mixed:
            reasons.append("Совпадает указанная кличка")
        if len(pool) > 1:
            reasons.append("Повторно использованный номер различён по дате или кличке")
        return Match([candidate], candidate, "inferred" if len(pool) > 1 else "normalized", reasons=reasons)

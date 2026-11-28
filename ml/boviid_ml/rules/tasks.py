"""Pure task lifecycle for signal follow-up. No storage, HTTP, or milk clearance."""

from dataclasses import asdict, dataclass, replace
from copy import deepcopy
from datetime import date, datetime
import hashlib
import json
from uuid import NAMESPACE_URL, uuid5

from .milk import MilkDecision, iso, require_id, require_time
from .signals import Signal, require_date, require_integer

WORKFLOW_VERSION = "1.0.0"
OPEN_STATES = {"new", "in_progress", "deferred"}
CLOSED_STATES = {"completed", "cancelled"}
TEMPLATES = {
    "high_scc": ("Проверить повышенный SCC", "vet", {"milk_test", "clinical_exam"}),
    "pregnancy_check": ("Внести результат проверки стельности", "vet", {"pregnancy_check"}),
    "repeat_breeders": ("Проверить повторные неудачные осеменения", "zootech", {"reproductive_exam"}),
    "expected_calving": ("Подготовить животное к ожидаемому отёлу", "operator", {"calving", "calving_preparation"}),
    "procedure_calendar": ("Выполнить плановое мероприятие", "vet", {"vet_procedure"}),
    "data_review": ("Разобрать историю и исходные данные", "zootech", {"history_review"}),
    "milk_control": ("Проверить ограничение по молоку", "vet", {"milk_clearance"}),
}
TRANSIENT_DETAILS = {"days_since", "days_remaining", "overdue"}


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class CompletionEvidence:
    record_id: str
    animal_id: str
    kind: str
    context_token: str
    occurred_at: datetime
    recorded_at: datetime
    related_source_ids: tuple[str, ...]


@dataclass(frozen=True)
class TaskAcknowledgement:
    staff_id: str
    shift_id: str
    context_revision: int
    seen_at: datetime


@dataclass(frozen=True)
class TaskEvent:
    id: str
    kind: str
    actor_id: str
    at: datetime
    payload_json: str
    command_token: str | None = None


@dataclass(frozen=True)
class Task:
    id: str
    namespace: str
    animal_id: str
    kind: str
    slot: str
    title: str
    recommended_role: str
    status: str
    version: int
    context_revision: int
    context_token: str
    context_json: str
    source_rules: tuple[str, ...]
    evidence_ids: tuple[str, ...]
    created_at: datetime
    context_started_at: datetime
    updated_at: datetime
    observed_at: datetime
    observation_state: str
    assignee_id: str | None = None
    due_on: date | None = None
    initial_due_on: date | None = None
    deferred_until: datetime | None = None
    completion: CompletionEvidence | None = None
    completed_on: date | None = None
    acknowledgements: tuple[TaskAcknowledgement, ...] = ()
    history: tuple[TaskEvent, ...] = ()

    @property
    def context(self):
        # Return a new object; caller cannot mutate the stored evidence snapshot.
        return json.loads(self.context_json)


@dataclass(frozen=True)
class TaskAction:
    id: str
    kind: str
    actor_id: str
    at: datetime
    expected_version: int
    assignee_id: str | None = None
    reason: str | None = None
    deferred_until: datetime | None = None
    due_on: date | None = None
    shift_id: str | None = None
    completion: CompletionEvidence | None = None


def _json_value(value):
    if isinstance(value, datetime):
        return iso(value)
    if type(value) is date:
        return value.isoformat()
    if isinstance(value, dict):
        return {k: _json_value(v) for k, v in value.items()}
    if isinstance(value, (tuple, list)):
        return [_json_value(v) for v in value]
    return value


def task_to_dict(task):
    raw = asdict(task)
    raw["context"] = json.loads(raw.pop("context_json"))
    for event in raw["history"]:
        event["payload"] = json.loads(event.pop("payload_json"))
    return _json_value(raw)


def task_from_dict(value):
    """Restore our JSON contract from trusted storage; this is not authentication."""
    raw = deepcopy(value)
    raw["context_json"] = canonical(raw.pop("context"))
    for name in ("created_at", "context_started_at", "updated_at", "observed_at", "deferred_until"):
        if raw.get(name) is not None:
            raw[name] = require_time(datetime.fromisoformat(raw[name]), name)
    for name in ("due_on", "initial_due_on", "completed_on"):
        if raw.get(name) is not None:
            raw[name] = date.fromisoformat(raw[name])
    completion = raw.get("completion")
    if completion is not None:
        for name in ("occurred_at", "recorded_at"):
            completion[name] = require_time(datetime.fromisoformat(completion[name]), name)
        completion["related_source_ids"] = tuple(completion["related_source_ids"])
        raw["completion"] = CompletionEvidence(**completion)
    acks = []
    for ack in raw.get("acknowledgements", []):
        ack["seen_at"] = require_time(datetime.fromisoformat(ack["seen_at"]), "seen_at")
        acks.append(TaskAcknowledgement(**ack))
    raw["acknowledgements"] = tuple(acks)
    history = []
    for event in raw["history"]:
        event["at"] = require_time(datetime.fromisoformat(event["at"]), "history.at")
        event["payload_json"] = canonical(event.pop("payload"))
        history.append(TaskEvent(**event))
    raw["history"] = tuple(history)
    raw["source_rules"], raw["evidence_ids"] = tuple(raw["source_rules"]), tuple(raw["evidence_ids"])
    task = Task(**raw)
    if task.context_token != digest(task.context):
        raise ValueError("Сохранённый контекст задания не соответствует токену")
    if (task.id != _task_id(task.namespace, task.animal_id, task.kind, task.slot)
            or task.status not in OPEN_STATES | CLOSED_STATES or task.kind not in TEMPLATES):
        raise ValueError("Неверный идентификатор или состояние задания")
    require_integer(task.version, "version")
    require_integer(task.context_revision, "context_revision")
    return task


def _system_event(task_id, version, kind, at, payload):
    return TaskEvent(str(uuid5(NAMESPACE_URL, f"boviid:workflow-event:{task_id}:{version}:{kind}")),
                     kind, "rules", at, canonical(payload))


def _task_id(namespace, animal_id, kind, slot):
    return str(uuid5(NAMESPACE_URL, canonical(["boviid-task", WORKFLOW_VERSION, namespace, animal_id, kind, slot])))


def _proposals(signals, milk_decisions, at, local_day):
    grouped, observations, seen = {}, {}, set()
    for signal in signals:
        require_id(signal.animal_id, "signal.animal_id")
        if signal.rule not in TEMPLATES or signal.rule in {"milk_control", "data_review"}:
            raise ValueError("Неизвестное правило сигнала")
        if signal.state not in {"attention", "review_required", "insufficient_data", "no_signal"}:
            raise ValueError("Неизвестное состояние сигнала")
        if require_date(date.fromisoformat(signal.as_of), "signal.as_of") != local_day:
            raise ValueError("Сигнал нужно пересчитать на локальную дату списка заданий")
        slot = ""
        if signal.rule == "procedure_calendar":
            if len(signal.evidence_ids) != 1:
                raise ValueError("Сигнал календаря должен ссылаться на один явный план")
            slot = signal.evidence_ids[0]
        observed_key = (signal.animal_id, signal.rule, slot)
        if observed_key in seen:
            raise ValueError("Повторный сигнал одного правила и контекста")
        seen.add(observed_key)
        observations[observed_key] = signal.state
        if not signal.requires_attention:
            continue
        if not signal.evidence_ids:
            raise ValueError("У задания должны быть исходные подтверждающие записи")
        for rid in signal.evidence_ids:
            require_id(rid, "evidence_id")
        kind = "data_review" if signal.state == "review_required" else signal.rule
        key = (signal.animal_id, kind, "" if kind == "data_review" else slot)
        details = {k: v for k, v in (signal.details or {}).items() if k not in TRANSIENT_DETAILS}
        item = {"rule": signal.rule, "state": signal.state, "reason_codes": sorted(set(signal.reason_codes)),
                "evidence_ids": sorted(set(signal.evidence_ids)), "details": details}
        grouped.setdefault(key, []).append(item)
    proposals = {}
    for key, items in grouped.items():
        items.sort(key=canonical)
        animal_id, kind, slot = key
        title, role, _ = TEMPLATES[kind]
        context = {"signals": items}
        due_on = None
        if kind != "data_review":
            field = {"pregnancy_check": "due_to", "expected_calving": "expected_date", "procedure_calendar": "due_on"}.get(kind)
            value = items[0]["details"].get(field) if field else None
            if value is not None:
                due_on = date.fromisoformat(value)
        proposals[key] = {"title": title, "recommended_role": role, "context_json": canonical(context),
                          "context_token": digest(context), "source_rules": tuple(sorted({i["rule"] for i in items})),
                          "evidence_ids": tuple(sorted({rid for i in items for rid in i["evidence_ids"]})), "due_on": due_on}
    seen_animals = set()
    for decision in milk_decisions:
        require_id(decision.animal_id, "milk.animal_id")
        if decision.animal_id in seen_animals:
            raise ValueError("Несколько решений по молоку для одного животного")
        seen_animals.add(decision.animal_id)
        if require_time(datetime.fromisoformat(decision.evaluated_at), "evaluated_at") != at:
            raise ValueError("Решение по молоку нужно пересчитать на время списка заданий")
        observations[(decision.animal_id, "milk_control", "")] = decision.state
        if decision.state not in {"withhold", "review_required"}:
            continue
        if not decision.treatment_ids:
            raise ValueError("Нет исходных курсов для задания по молоку")
        context = {"milk_evidence_token": decision.evidence_token, "milk_state": decision.state,
                   "reason_codes": sorted(decision.reason_codes), "earliest_review_at": decision.earliest_review_at}
        proposals[(decision.animal_id, "milk_control", "")] = {
            "title": "Контролировать ограничение по молоку" if decision.state == "withhold" else "Проверить допуск молока",
            "recommended_role": "operator" if decision.state == "withhold" else "vet",
            "context_json": canonical(context), "context_token": digest(context), "source_rules": ("milk_control",),
            "evidence_ids": tuple(sorted(decision.treatment_ids)), "due_on": None}
    return proposals, observations


def reconcile_tasks(existing, signals, as_of, namespace, milk_decisions=()):
    """Reconcile a complete trusted snapshot; absence never marks work completed."""
    require_id(namespace, "namespace")
    at = require_time(as_of, "as_of")
    local_day = as_of.date()
    proposed, observations = _proposals(signals, milk_decisions, at, local_day)
    tasks, seen = [], set()
    for task in existing:
        if task.namespace != namespace or task.id in seen:
            raise ValueError("Неверное пространство имён или повторный ID задания")
        if task.id != _task_id(namespace, task.animal_id, task.kind, task.slot):
            raise ValueError("ID задания не соответствует его контексту")
        if at < task.observed_at or at < task.updated_at:
            raise ValueError("Нельзя применить более старый снимок к текущему заданию")
        seen.add(task.id)
        key = (task.animal_id, task.kind, task.slot)
        proposal = proposed.pop(key, None)
        if proposal is None:
            if task.kind == "data_review":
                states = [observations.get((task.animal_id, item["rule"],
                           item["evidence_ids"][0] if item["rule"] == "procedure_calendar" else ""))
                          for item in task.context["signals"]]
            else:
                states = [observations.get((task.animal_id, rule, task.slot if rule == "procedure_calendar" else ""))
                          for rule in task.source_rules]
            if "review_required" in states:
                observation = "review_required"
            elif "insufficient_data" in states:
                observation = "insufficient_data"
            elif any(s is not None for s in states):
                observation = "not_observed"
            else:
                observation = "not_in_snapshot"
            if observation != task.observation_state:
                event = _system_event(task.id, task.version + 1, "observation_changed", at,
                                      {"before": task.observation_state, "after": observation})
                task = replace(task, observation_state=observation, updated_at=at, version=task.version + 1,
                               history=(*task.history, event))
            tasks.append(replace(task, observed_at=at))
        elif proposal["context_token"] == task.context_token:
            if task.observation_state != "present":
                event = _system_event(task.id, task.version + 1, "observation_changed", at,
                                      {"before": task.observation_state, "after": "present"})
                task = replace(task, observation_state="present", updated_at=at, version=task.version + 1,
                               history=(*task.history, event))
            tasks.append(replace(task, observed_at=at))
        else:
            event = _system_event(task.id, task.version + 1, "signal_updated", at,
                                  {"previous_context_token": task.context_token, "context_token": proposal["context_token"],
                                   "previous_context": task.context, "context": json.loads(proposal["context_json"]),
                                   "previous_due_on": _json_value(task.due_on), "due_on": _json_value(proposal["due_on"]),
                                   "previous_status": task.status, "previous_completion": _json_value(asdict(task.completion)) if task.completion else None})
            tasks.append(replace(task, **proposal, status="new", version=task.version + 1,
                                 context_revision=task.context_revision + 1, context_started_at=at,
                                 updated_at=at, observed_at=at, observation_state="present", deferred_until=None,
                                 completion=None, completed_on=None,
                                 assignee_id=task.assignee_id if task.recommended_role == proposal["recommended_role"] else None,
                                 history=(*task.history, event)))
    for (animal_id, kind, slot), proposal in proposed.items():
        task_id = _task_id(namespace, animal_id, kind, slot)
        event = _system_event(task_id, 1, "created_from_signal", at,
                              {"context_token": proposal["context_token"], "source_rules": proposal["source_rules"]})
        tasks.append(Task(task_id, namespace, animal_id, kind, slot, status="new", version=1, context_revision=1,
                          created_at=at, context_started_at=at, updated_at=at, observed_at=at,
                          observation_state="present", initial_due_on=proposal["due_on"], history=(event,), **proposal))
    return sorted(tasks, key=lambda task: (task.animal_id, task.kind, task.slot))


def _completion_payload(evidence):
    return _json_value(asdict(evidence)) if evidence is not None else None


def apply_task_action(task, action, milk_decision=None):
    """Validate one task command. Caller authorizes actor and resolves record IDs."""
    require_id(action.id, "action.id")
    require_id(action.actor_id, "actor_id")
    at = require_time(action.at, "action.at")
    require_integer(action.expected_version, "expected_version")
    raw_action = _json_value(asdict(action))
    command_token = digest(raw_action)
    for event in task.history:
        if event.id == action.id:
            if event.command_token != command_token:
                raise ValueError("ID команды уже использован с другими параметрами")
            return task
    if action.expected_version != task.version:
        raise ValueError("Задание изменилось; перечитайте текущую версию")
    if at < max(task.updated_at, task.observed_at):
        raise ValueError("Действие раньше последнего состояния задания")
    if task.status not in OPEN_STATES | CLOSED_STATES:
        raise ValueError("Неизвестное состояние задания")
    updates = {}
    kind = action.kind
    if kind == "reopen":
        if task.status not in CLOSED_STATES or not action.reason or not action.reason.strip():
            raise ValueError("Повторное открытие требует закрытого задания и причины")
        updates = {"status": "new", "completion": None, "completed_on": None, "deferred_until": None,
                   "context_revision": task.context_revision + 1, "context_started_at": at}
    else:
        if task.status not in OPEN_STATES:
            raise ValueError("Закрытое задание сначала нужно открыть повторно")
        if kind == "assign":
            require_id(action.assignee_id, "assignee_id")
            updates["assignee_id"] = action.assignee_id
        elif kind == "start":
            assignee = task.assignee_id or action.actor_id
            if assignee != action.actor_id:
                raise ValueError("Начать задание может назначенный исполнитель")
            updates = {"status": "in_progress", "assignee_id": assignee, "deferred_until": None}
        elif kind == "acknowledge":
            require_id(action.shift_id, "shift_id")
            ack = TaskAcknowledgement(action.actor_id, action.shift_id, task.context_revision, at)
            updates["acknowledgements"] = (*task.acknowledgements, ack)
        elif kind == "defer":
            if not action.reason or not action.reason.strip():
                raise ValueError("Для переноса нужна причина")
            until = require_time(action.deferred_until, "deferred_until")
            if until <= at:
                raise ValueError("Перенос должен быть на будущее время")
            updates = {"status": "deferred", "deferred_until": until}
        elif kind == "set_due":
            due = require_date(action.due_on, "due_on")
            if due < action.at.date() or not action.reason or not action.reason.strip():
                raise ValueError("Новый срок должен быть не раньше сегодня; нужна причина изменения")
            updates = {"due_on": due, "initial_due_on": task.initial_due_on or due}
        elif kind == "cancel":
            if task.kind == "milk_control":
                raise ValueError("Отмена задания не может снять действующее ограничение по молоку")
            if not action.reason or not action.reason.strip():
                raise ValueError("Для отмены нужна причина")
            updates = {"status": "cancelled", "deferred_until": None}
        elif kind == "complete":
            if task.status != "in_progress" or task.assignee_id != action.actor_id:
                raise ValueError("Завершить задание может его исполнитель после начала работы")
            evidence = action.completion
            if evidence is None:
                raise ValueError("Для завершения нужна подтверждающая запись")
            require_id(evidence.record_id, "completion.record_id")
            occurred = require_time(evidence.occurred_at, "occurred_at")
            recorded = require_time(evidence.recorded_at, "recorded_at")
            if evidence.animal_id != task.animal_id or evidence.context_token != task.context_token:
                raise ValueError("Подтверждение относится к другому животному или версии сигнала")
            if evidence.kind not in TEMPLATES[task.kind][2]:
                raise ValueError("Тип подтверждения не подходит для этого задания")
            for rid in evidence.related_source_ids:
                require_id(rid, "related_source_id")
            if occurred < task.context_started_at or occurred > recorded or recorded > at:
                raise ValueError("Дата подтверждения не согласуется с текущим заданием")
            if evidence.record_id in task.evidence_ids or not set(task.evidence_ids) <= set(evidence.related_source_ids):
                raise ValueError("Нужна новая запись с привязкой ко всем основаниям задания")
            if task.kind == "milk_control":
                if (not isinstance(milk_decision, MilkDecision) or not milk_decision.clearance_recorded
                        or milk_decision.animal_id != task.animal_id
                        or require_time(datetime.fromisoformat(milk_decision.evaluated_at), "evaluated_at") != at
                        or milk_decision.evidence_token != task.context.get("milk_evidence_token")):
                    raise ValueError("Нужно свежее подтверждение допуска из алгоритма молока")
            evidence = replace(evidence, occurred_at=occurred, recorded_at=recorded,
                               related_source_ids=tuple(evidence.related_source_ids))
            updates = {"status": "completed", "completion": evidence, "completed_on": action.at.date(), "deferred_until": None}
        else:
            raise ValueError("Неизвестное действие с заданием")
    event = TaskEvent(action.id, kind, action.actor_id, at,
                      canonical({"before_status": task.status, "reason": action.reason,
                                 "assignee_id": updates.get("assignee_id", task.assignee_id),
                                 "deferred_until": iso(updates.get("deferred_until")),
                                 "due_on": _json_value(updates.get("due_on", task.due_on)),
                                 "completion": _completion_payload(action.completion)}), command_token)
    return replace(task, **updates, updated_at=at, version=task.version + 1, history=(*task.history, event))


def task_view(task, as_of, shift_id=None):
    at = require_time(as_of, "as_of")
    if at < max(task.updated_at, task.observed_at):
        raise ValueError("Нельзя показать текущее задание на более раннюю дату")
    opened = task.status in OPEN_STATES
    view = task_to_dict(task)
    view.update({"overdue": opened and task.due_on is not None and task.due_on < as_of.date(),
                 "completed_late": task.status == "completed" and task.due_on is not None and task.completed_on > task.due_on,
                 "deferred_now": opened and task.deferred_until is not None and at < task.deferred_until,
                 "defer_elapsed": task.status == "deferred" and task.deferred_until is not None and at >= task.deferred_until,
                 "acknowledged_in_shift": bool(shift_id) and any(a.shift_id == shift_id
                     and a.context_revision == task.context_revision and a.seen_at <= at for a in task.acknowledgements)})
    return view


def build_work_list(tasks, as_of, assignee_id=None, shift_id=None, include_deferred=False):
    """Display filter only. It does not authenticate a user or grant data access."""
    require_time(as_of, "as_of")
    if assignee_id is not None:
        require_id(assignee_id, "assignee_id")
    if shift_id is not None:
        require_id(shift_id, "shift_id")
    rows, seen = [], set()
    for task in tasks:
        if task.id in seen:
            raise ValueError("Повторный ID задания в рабочем списке")
        seen.add(task.id)
        if task.status not in OPEN_STATES:
            continue
        if assignee_id is not None and task.assignee_id != assignee_id:
            continue
        view = task_view(task, as_of, shift_id)
        if view["deferred_now"] and not include_deferred:
            continue
        rows.append(view)
    return sorted(rows, key=lambda row: (not row["overdue"], row["due_on"] or "9999-12-31", row["created_at"], row["id"]))

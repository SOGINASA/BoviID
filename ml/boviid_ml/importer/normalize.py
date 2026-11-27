"""Conservative normalization. No inferred clinical values or repaired tag digits."""

import math
import re
from datetime import datetime

from .dictionaries import BREEDS, GROUPS
from .reader import SourceRow
from .schema import SHEETS


def text(value):
    if value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if not math.isfinite(value):
            raise ValueError("Число должно быть конечным")
        if float(value).is_integer():
            return str(int(value))
    return str(value).strip() or None


def key(value):
    return re.sub(r"\s+", " ", (text(value) or "").casefold().replace("ё", "е"))


def normalize_tag(value):
    return re.sub(r"\s+", "", text(value) or "").upper() or None


def normalize_date(value, date_order="unconfirmed"):
    value = text(value)
    slash = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})", value)
    if slash:
        first, second = int(slash[1]), int(slash[2])
        if date_order == "unconfirmed" and first <= 12 and second <= 12 and first != second:
            raise ValueError("Нужно подтвердить порядок дня и месяца")
    for fmt in ("%Y-%m-%d", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S",
                "%d.%m.%Y", "%d.%m.%y", "%d/%m/%Y", "%d/%m/%y"):
        try:
            return datetime.strptime(value, fmt).date().isoformat()
        except ValueError:
            pass
    raise ValueError("Нераспознанная дата")


SEX = {"т": "female", "телка": "female", "телочка": "female", "бычок": "male", "б": "male"}
STATUS = {"в стаде": "in_herd", "продан": "sold", "продана": "sold", "выбыл": "disposed",
          "выбыла": "disposed", "выбракована": "culled", "погибла": "died"}
PREGNANCY = {"стельная": "pregnant", "яловая": "open"}
BOOLEAN = {"да": True, "нет": False, "true": True, "false": False, "1": True, "0": False}


def normalize_row(source: SourceRow, date_order="unconfirmed"):
    normalized, issues, changes = {}, [], []
    for header, (field, kind, required) in SHEETS[source.sheet].items():
        value = source.raw[header]
        normalized[field] = None
        if source.types[header] in {"f", "e"}:
            issues.append(("formula_or_cell_error", field, "Формула или ошибка Excel требует проверки"))
            continue
        try:
            if text(value) is None:
                if required:
                    issues.append(("missing_value", field, "Не заполнено обязательное поле"))
                continue
            if kind == "date":
                result = normalize_date(value, date_order)
            elif kind == "identifier":
                result = text(value)
                if not re.fullmatch(r"[0-9]+", result):
                    raise ValueError("Инвентарный номер должен содержать целые цифры")
            elif kind == "tag":
                result = normalize_tag(value)
            elif kind in {"number", "integer"}:
                if isinstance(value, bool):
                    raise ValueError("Логическое значение вместо числа")
                number = float(text(value).replace(",", "."))
                if not math.isfinite(number) or number < 0:
                    raise ValueError("Требуется конечное неотрицательное число")
                if kind == "integer" and not number.is_integer():
                    raise ValueError("Требуется целое число")
                result = int(number) if kind == "integer" else number
            elif kind in {"sex", "status", "pregnancy", "boolean"}:
                mapping = {"sex": SEX, "status": STATUS, "pregnancy": PREGNANCY, "boolean": BOOLEAN}[kind]
                if key(value) not in mapping:
                    raise ValueError("Неизвестное значение справочника")
                result = mapping[key(value)]
            elif kind in {"breed", "group"}:
                mapping = BREEDS if kind == "breed" else GROUPS
                result = mapping.get(key(value), text(value))
                if key(value) not in mapping:
                    issues.append(("unknown_dictionary_value", field, "Новое значение сохранено и требует проверки справочника"))
            else:
                result = text(value)
            if field == "course_days" and result < 1:
                raise ValueError("Длительность курса должна быть больше нуля")
            normalized[field] = result
            if result != value or type(result) is not type(value):
                changes.append({"field": field, "before": value, "after": result})
        except (ValueError, TypeError, OverflowError) as error:
            code = "date_format_requires_confirmation" if "порядок дня" in str(error) else "invalid_value"
            issues.append((code, field, str(error)))
    for header in set(source.raw) - set(SHEETS[source.sheet]):
        issues.append(("unmapped_column", header, "Колонка сохранена в оригинале, но ещё не имеет правила переноса"))
    if source.sheet == "Ветжурнал":
        # The workbook records courses, not actual administrations or clearance.
        normalized["administration_history_known"] = False
        normalized["milk_clearance_confirmed"] = False
    return normalized, issues, changes

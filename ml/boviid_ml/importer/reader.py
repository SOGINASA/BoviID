"""Strict workbook reader; preserves cell types, formulas, and Excel row numbers."""

from dataclasses import dataclass
from datetime import date, datetime, time
from pathlib import Path

import openpyxl

from .schema import SHEETS


@dataclass
class SourceRow:
    sheet: str
    row: int
    raw: dict
    types: dict


def read_workbook(path: Path) -> list[SourceRow]:
    result = []
    wb = openpyxl.load_workbook(path, read_only=True, data_only=False)
    try:
        missing = set(SHEETS) - set(wb.sheetnames)
        if missing:
            raise ValueError(f"Отсутствуют листы: {', '.join(sorted(missing))}")
        unexpected = set(wb.sheetnames) - set(SHEETS) - {"Описание"}
        if unexpected:
            raise ValueError(f"Неизвестные листы: {', '.join(sorted(unexpected))}")
        for name in SHEETS:
            rows = iter(wb[name].iter_rows())
            header_cells = next(rows, ())
            headers = [str(c.value).strip() if c.value is not None else "" for c in header_cells]
            while headers and not headers[-1]:
                headers.pop()
            if not headers or "" in headers or len(headers) != len(set(headers)):
                raise ValueError(f"Пустые или повторяющиеся заголовки: {name}")
            missing_columns = set(SHEETS[name]) - set(headers)
            if missing_columns:
                raise ValueError(f"На листе {name} нет колонок: {', '.join(sorted(missing_columns))}")
            for row_number, cells in enumerate(rows, 2):
                if all(c.value is None or str(c.value).strip() == "" for c in cells):
                    continue
                if any(c.value is not None for c in cells[len(headers):]):
                    raise ValueError(f"Данные за пределами заголовков: {name}, строка {row_number}")
                raw, types = {}, {}
                for index, header in enumerate(headers):
                    cell = cells[index] if index < len(cells) else None
                    value = cell.value if cell else None
                    kind = "null" if value is None else (cell.data_type if cell else "null")
                    if isinstance(value, (datetime, date, time)):
                        kind = type(value).__name__
                        value = value.isoformat()
                    raw[header], types[header] = value, kind
                result.append(SourceRow(name, row_number, raw, types))
    finally:
        wb.close()
    return result

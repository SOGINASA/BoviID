"""Upload through the UI: Excel -> cleaned fixtures -> SQL script -> psql, into an empty DB.

Same path as ``make load-db``; runs inside the ML service, which has the database URL
and the ``psql`` client. Only a database without animals is filled: re-importing over
existing data (manual events, audit) is a deliberate operator action (``make load-db REPLACE=1``).
"""

import importlib.util
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import zipfile

from . import dbload

_lock = threading.Lock()


class ImportUnavailable(Exception):
    pass


class ImportFailed(Exception):
    pass


def _builder():
    """The workbook cleaner lives in web/mock/build_fixtures.py (copied into the image)."""
    try:
        from . import _fixtures_builder
        return _fixtures_builder.build
    except ImportError:
        path = Path(__file__).resolve().parents[2] / "web" / "mock" / "build_fixtures.py"
        if not path.is_file():
            raise ImportUnavailable("Обработчик Excel не найден")
        spec = importlib.util.spec_from_file_location("boviid_fixtures_builder", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module.build


def safe_name(name):
    base = os.path.basename(str(name or "")).strip()
    base = re.sub(r"[\x00-\x1f/\\:*?\"<>|]", "_", base)[:120]
    return base if base.lower().endswith(".xlsx") and len(base) > 5 else "upload.xlsx"


def import_workbook(raw, file_name):
    dsn = os.environ.get("DATABASE_URL", "")
    if not dsn:
        raise ImportUnavailable("Сервису не задан DATABASE_URL")
    if not raw.startswith(b"PK"):
        raise ValueError("Файл не похож на книгу Excel .xlsx")
    if not _lock.acquire(blocking=False):
        raise ImportFailed("Уже идёт другой импорт")
    try:
        build = _builder()
        with tempfile.TemporaryDirectory(prefix="boviid-import-") as tmp:
            path = Path(tmp) / safe_name(file_name)
            path.write_bytes(raw)
            try:
                db = build(str(path))
            except (KeyError, ValueError, TypeError, IndexError, zipfile.BadZipFile) as error:
                raise ValueError("Книга не соответствует формату кейса: " + type(error).__name__) from error
            script, report = dbload.build(db)
        try:
            done = subprocess.run(["psql", dsn, "-q", "-v", "ON_ERROR_STOP=1"], input=script.encode("utf-8"),
                                  capture_output=True, timeout=900, check=False)
        except FileNotFoundError as error:
            raise ImportUnavailable("В сервисе нет клиента psql") from error
        if done.returncode != 0:
            lines = [l for l in done.stderr.decode("utf-8", "replace").splitlines() if l.startswith("ERROR")]
            message = lines[0].split(":", 1)[-1].strip() if lines else "psql завершился с ошибкой"
            raise ImportFailed(message[:300])
        return {"batch_id": report["batch_id"], "rows": report["rows"], "identifier_fixes": report["identifier_fixes"],
                "as_of": report["as_of"]}
    finally:
        _lock.release()

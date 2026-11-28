"""Small internal HTTP transport. No database access, storage, or public port."""

import argparse
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import os
import threading
import urllib.parse

from . import serving, workbook_import
from .integration import CONTRACT_VERSION, evaluate_snapshot

MAX_BODY = 16 * 1024 * 1024


def unique_object(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError("Повторный ключ JSON")
        value[key] = item
    return value


def reject_constant(value):
    raise ValueError("Неконечное число JSON")


def make_server(host, port, token):
    if len(token) < 32:
        raise ValueError("ML_SERVICE_TOKEN должен содержать не менее 32 символов")
    slots = threading.BoundedSemaphore(4)

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(15)

        def log_message(self, *_):
            pass  # Never log payloads, credentials, or individual animal records.

        def reply(self, status, body):
            raw = json.dumps(body, ensure_ascii=False, allow_nan=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def authorized(self):
            supplied = self.headers.get("Authorization", "").encode()
            if not hmac.compare_digest(supplied, ("Bearer " + token).encode()):
                self.reply(401, {"code": "unauthorized"})
                return False
            return True

        def do_GET(self):
            if self.path == "/health":
                self.reply(200, {"ok": True, "contract_version": CONTRACT_VERSION})
            elif self.path == "/v1/models":
                if not self.authorized():
                    return
                try:
                    self.reply(200, serving.models())
                except Exception:
                    logging.exception("Model metadata failed")
                    self.reply(500, {"code": "models_failed"})
            else:
                self.reply(404, {"code": "not_found"})

        def do_POST(self):
            self.close_connection = True
            routes = {"/v1/evaluate": evaluate_snapshot, "/v1/predict/conception": serving.predict_conception,
                      "/v1/predict/batch": serving.predict_batch}
            handler = routes.get(self.path)
            if self.path == "/v1/import":
                self.import_workbook()
                return
            if handler is None:
                self.reply(404, {"code": "not_found"})
                return
            if not self.authorized():
                return
            if self.headers.get("Transfer-Encoding"):
                self.reply(400, {"code": "invalid_transfer_encoding"})
                return
            if self.headers.get_content_type() != "application/json":
                self.reply(415, {"code": "json_required"})
                return
            try:
                size = int(self.headers.get("Content-Length", "-1"))
            except ValueError:
                size = -1
            if size < 0 or size > MAX_BODY:
                self.reply(413 if size > MAX_BODY else 411, {"code": "invalid_body_size"})
                return
            if not slots.acquire(blocking=False):
                self.reply(503, {"code": "busy"})
                return
            try:
                raw = self.rfile.read(size)
                if len(raw) != size:
                    raise ValueError("Неполное тело запроса")
                request = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object, parse_constant=reject_constant)
                result = handler(request)
                self.reply(200, result)
            except serving.ModelNotReady:
                self.reply(503, {"code": "model_not_ready", "message": "Модель прогноза ещё не обучена"})
            except (ValueError, TypeError, KeyError, OverflowError, RecursionError):
                self.reply(422, {"code": "invalid_snapshot", "message": "Проверьте контракт снимка данных"})
            except (TimeoutError, ConnectionError):
                pass
            except Exception:
                logging.exception("Rule evaluation failed")
                self.reply(500, {"code": "evaluation_failed"})
            finally:
                slots.release()

        def import_workbook(self):
            if not self.authorized():
                return
            if self.headers.get("Transfer-Encoding") or self.headers.get_content_type() != "application/octet-stream":
                self.reply(415, {"code": "xlsx_bytes_required"})
                return
            try:
                size = int(self.headers.get("Content-Length", "-1"))
            except ValueError:
                size = -1
            if size <= 0 or size > MAX_BODY:
                self.reply(413 if size > MAX_BODY else 411, {"code": "invalid_body_size"})
                return
            try:
                raw = self.rfile.read(size)
                if len(raw) != size:
                    raise ValueError("Неполное тело запроса")
                name = urllib.parse.unquote(self.headers.get("X-File-Name", "upload.xlsx"))
                self.reply(200, workbook_import.import_workbook(raw, name))
            except workbook_import.ImportUnavailable as error:
                self.reply(503, {"code": "import_unavailable", "message": str(error)})
            except workbook_import.ImportFailed as error:
                self.reply(409, {"code": "import_failed", "message": str(error)})
            except ValueError as error:
                self.reply(422, {"code": "invalid_workbook", "message": str(error)})
            except (TimeoutError, ConnectionError):
                pass
            except Exception:
                logging.exception("Workbook import failed")
                self.reply(500, {"code": "import_failed", "message": "Не удалось обработать файл"})

    return ThreadingHTTPServer((host, port), Handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8090)
    args = parser.parse_args()
    server = make_server(args.host, args.port, os.environ.get("ML_SERVICE_TOKEN", ""))
    for name, loader in (("conception", serving.load_conception), ("cull_risk_90d", serving.load_cull)):
        try:
            bundle = loader()
            logging.warning("%s model: %s", name, bundle["metadata"]["model_version"] if bundle else "not configured")
        except serving.ModelNotReady as error:
            logging.warning("%s model unavailable: %s", name, error)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

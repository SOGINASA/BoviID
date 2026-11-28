# BoviID — служебные команды. Нужен Excel заказчика: XLSX=путь/к/файлу.xlsx
XLSX    ?= data/source.xlsx
AS_OF   ?= 2026-10-31
PYTHON  ?= python3
STAGED  ?= data/staged
STAMP   := $(shell date +%Y%m%d-%H%M%S)
export PYTHONPATH := ml
export LOKY_MAX_CPU_COUNT := 2

.PHONY: stage train load-db test-ml

## Перенос данных Excel в PostgreSQL запущенного docker compose (пустая база).
## REPLACE=1 — сначала очистить животных и импорт (пользователи и группы сохраняются).
load-db:
	$(PYTHON) web/mock/build_fixtures.py "$(XLSX)"
	$(PYTHON) -m boviid_ml.dbload --fixtures web/mock/.data/db.json --output data/load.sql $(if $(REPLACE),--replace,)
	docker compose exec -T db sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < data/load.sql

## Проверенный пакет данных из Excel (data/staged/<batch_id>)
stage:
	$(PYTHON) -m boviid_ml.importer --input "$(XLSX)" --output $(STAGED)

## Обучение моделей оплодотворения и выбраковки: ml/artifacts/<модель>/<версия>/ + metrics.json,
## CURRENT указывает ML-сервису новую версию. Не запускается при старте контейнеров.
train: stage
	$(PYTHON) -m boviid_ml.models.conception_v2 \
	  --package $$(ls -d $(STAGED)/*/ | head -n 1) \
	  --output ml/artifacts/conception/v2.1-$(STAMP) \
	  --as-of $(AS_OF) --evaluate-reused-holdout --promote
	$(PYTHON) web/mock/build_fixtures.py "$(XLSX)"
	$(PYTHON) -m boviid_ml.models.cull_risk --fixtures web/mock/.data/db.json \
	  --output ml/artifacts/cull_risk_90d/v1.0-$(STAMP) --promote

test-ml:
	cd ml && $(PYTHON) -m pytest -q

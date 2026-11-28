# BoviID — служебные команды. Нужен Excel заказчика: XLSX=путь/к/файлу.xlsx
XLSX    ?= data/source.xlsx
AS_OF   ?= 2026-10-31
PYTHON  ?= python3
STAGED  ?= data/staged
STAMP   := $(shell date +%Y%m%d-%H%M%S)
export PYTHONPATH := ml
export LOKY_MAX_CPU_COUNT := 2

.PHONY: stage train test-ml

## Проверенный пакет данных из Excel (data/staged/<batch_id>)
stage:
	$(PYTHON) -m boviid_ml.importer --input "$(XLSX)" --output $(STAGED)

## Обучение модели оплодотворения: ml/artifacts/conception/<версия>/ + metrics.json,
## CURRENT указывает ML-сервису новую версию. Не запускается при старте контейнеров.
train: stage
	$(PYTHON) -m boviid_ml.models.conception_v2 \
	  --package $$(ls -d $(STAGED)/*/ | head -n 1) \
	  --output ml/artifacts/conception/v2.1-$(STAMP) \
	  --as-of $(AS_OF) --evaluate-reused-holdout --promote

test-ml:
	cd ml && $(PYTHON) -m pytest -q

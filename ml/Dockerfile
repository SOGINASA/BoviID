FROM python:3.11-slim
WORKDIR /app
# psql runs the generated load script for uploads through the UI (ml/boviid_ml/workbook_import.py).
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client && rm -rf /var/lib/apt/lists/*
COPY ml/pyproject.toml ml/requirements-serving.txt ./
COPY ml/boviid_ml ./boviid_ml
COPY web/mock/build_fixtures.py ./boviid_ml/_fixtures_builder.py
RUN pip install --no-cache-dir -c requirements-serving.txt ".[serving]" && useradd --system --uid 10001 boviid
USER boviid
ENV ML_ARTIFACTS_DIR=/app/artifacts
EXPOSE 8090
CMD ["python", "-m", "boviid_ml.service", "--host", "0.0.0.0", "--port", "8090"]

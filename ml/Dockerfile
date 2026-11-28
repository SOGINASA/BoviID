FROM python:3.11-slim
WORKDIR /app
COPY ml/pyproject.toml ml/requirements-serving.txt ./
COPY ml/boviid_ml ./boviid_ml
RUN pip install --no-cache-dir -c requirements-serving.txt ".[serving]" && useradd --system --uid 10001 boviid
USER boviid
ENV ML_ARTIFACTS_DIR=/app/artifacts
EXPOSE 8090
CMD ["python", "-m", "boviid_ml.service", "--host", "0.0.0.0", "--port", "8090"]

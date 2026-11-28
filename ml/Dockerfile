FROM python:3.11-slim
WORKDIR /app
COPY ml/pyproject.toml ./
COPY ml/boviid_ml ./boviid_ml
RUN pip install --no-cache-dir . && useradd --system --uid 10001 boviid
USER boviid
EXPOSE 8090
CMD ["python", "-m", "boviid_ml.service", "--host", "0.0.0.0", "--port", "8090"]

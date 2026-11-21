FROM prefecthq/prefect:3.9.4-python3.12
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV PYTHONPATH=/app TZ=America/Recife

FROM prefecthq/prefect:3.9.4-python3.12
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# Sem commit informado, a imagem se identifica pelo conteúdo do código.
ARG AEDES_VERSAO=
RUN if [ -n "$AEDES_VERSAO" ]; then printf '%s' "$AEDES_VERSAO"; \
    else printf 'codigo-%s' "$(find aedes -type f ! -path '*/__pycache__/*' -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-12)"; \
    fi > /etc/aedes-versao && chmod 644 /etc/aedes-versao
ENV PYTHONPATH=/app TZ=America/Recife

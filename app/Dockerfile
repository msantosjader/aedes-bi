FROM node:24-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.24-alpine AS api
WORKDIR /src
COPY app/go.mod app/go.sum ./
RUN go mod download
COPY app/ ./
RUN rm -rf static && mkdir static
COPY --from=web /web/dist/ ./static/
COPY apresentacao/aedes-bi-engenharia-de-dados.html ./static/apresentacoes/engenharia.html
COPY apresentacao/aedes-bi-analise-visualizacao-dados.html ./static/apresentacoes/visualizacao.html
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /aedes .

FROM scratch
COPY --from=api /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=api /aedes /aedes
USER 10001
EXPOSE 8080
ENTRYPOINT ["/aedes"]

# Medição do mapa estadual

Validação realizada em 21/11/2026 contra o banco e os serviços Docker locais. O endpoint usa agregado municipal no enquadramento estadual e retorna hexágonos apenas dentro do bbox enviado pelo mapa em zoom 11 ou maior.

| Consulta | Status | Tempo | Resposta |
|---|---:|---:|---:|
| Chuva estadual, agregado municipal | 200 | 0,198 s | 659 B |
| Chuva estadual, bbox `-35,-8.3,-34.7,-7.7` | 200 | 0,084 s | 14.140 B, 477 hexágonos |
| Temperatura, mesmo bbox | 200 | 0,060 s | 6.741 B, 477 hexágonos |
| Bbox malformado | 400 | 0,006 s | 35 B |
| Geometrias dos 185 municípios | 200 | 0,076 s | 185.373 B |

Os tempos são de uma rodada local e servem como linha de base, não como garantia para qualquer hardware. O banco ainda não contém a carga histórica estadual; os valores disponíveis cobrem apenas parte dos municípios, enquanto o teste de geometria inclui os 185 limites.

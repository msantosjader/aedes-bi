-- Até hoje, dia sem período no calendário é falta de água (0 h).
-- Data futura sem período, ou dia sem calendário em toda a rede, continua "não publicado".
ALTER TABLE gold.compesa_area_dia DROP CONSTRAINT compesa_area_dia_situacao_check;
ALTER TABLE gold.compesa_area_dia ADD CONSTRAINT compesa_area_dia_situacao_check
  CHECK (situacao IN ('publicado', 'sem_periodo', 'nao_publicado', 'sem_dados'));

CREATE OR REPLACE FUNCTION gold.atualizar_compesa(p_ini date, p_fim date) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
  v_hoje date := (now() AT TIME ZONE 'America/Recife')::date;
BEGIN
  CREATE TEMP TABLE _ev ON COMMIT DROP AS
    SELECT area_id, tipo, inicio, fim, colapso, natureza, g::date AS data
    FROM silver.v_compesa_evento e
    CROSS JOIN LATERAL generate_series(
      GREATEST(e.inicio::date, p_ini)::timestamp,
      LEAST((e.fim - interval '1 microsecond')::date, p_fim)::timestamp,
      interval '1 day') g
    WHERE e.fim > e.inicio AND e.inicio < (p_fim + 1)::timestamp AND e.fim > p_ini::timestamp;

  DELETE FROM gold.compesa_area_dia WHERE data BETWEEN p_ini AND p_fim;

  INSERT INTO gold.compesa_area_dia (area_id, data, horas_agua, manutencao, natureza, status, situacao, ultimo_dia, ultimo_horas)
  WITH dias AS (
    SELECT g::date AS data FROM generate_series(p_ini::timestamp, p_fim::timestamp, interval '1 day') g
  ), dias_rede AS (
    SELECT DISTINCT data FROM _ev WHERE tipo = 'periodo' AND colapso = 0
  ), ext AS (
    SELECT area_id, min(inicio)::date AS ini, max(fim)::date AS fim, max(fim) AS fim_ts
    FROM silver.v_compesa_evento WHERE tipo = 'periodo' AND colapso = 0 GROUP BY 1
  ), regime AS (
    -- Média de horas por dia nos últimos 28 dias publicados da área.
    SELECT area_id, sum(extract(epoch FROM upper(r) - lower(r))) / 3600 / 28 AS h
    FROM (
      SELECT v.area_id, unnest(range_agg(tsrange(GREATEST(v.inicio, x.fim_ts - interval '28 days'), LEAST(v.fim, x.fim_ts)))) AS r
      FROM silver.v_compesa_evento v JOIN ext x USING (area_id)
      WHERE v.tipo = 'periodo' AND v.colapso = 0 AND v.fim > v.inicio AND v.fim > x.fim_ts - interval '28 days'
      GROUP BY v.area_id
    ) u GROUP BY 1
  ), horas AS (
    SELECT area_id, data, sum(extract(epoch FROM upper(r) - lower(r))) / 3600 AS h
    FROM (
      SELECT area_id, data, unnest(range_agg(tsrange(GREATEST(inicio, data::timestamp), LEAST(fim, (data + 1)::timestamp)))) AS r
      FROM _ev WHERE tipo = 'periodo' AND colapso = 0 GROUP BY area_id, data
    ) u GROUP BY 1, 2
  ), serv AS (
    SELECT area_id, data, string_agg(DISTINCT natureza, '; ') AS natureza
    FROM _ev WHERE tipo = 'servico' GROUP BY 1, 2
  ), base AS (
    SELECT a.area_id, d.data, x.fim AS ultimo_dia, r.data IS NOT NULL AS rede, x.ini, x.fim,
      EXISTS (
        SELECT 1 FROM silver.compesa_captura c
        WHERE c.area_id = a.area_id AND c.janela_ini <= d.data::timestamp AND c.janela_fim >= (d.data + 1)::timestamp
      ) AS coberto
    FROM ref.area_compesa a CROSS JOIN dias d
    LEFT JOIN dias_rede r ON r.data = d.data
    LEFT JOIN ext x ON x.area_id = a.area_id
  ), c AS (
    SELECT *, COALESCE(rede AND coberto AND (data <= v_hoje OR data BETWEEN ini AND fim), false) AS conhecido,
      (coberto AND NOT COALESCE(rede AND (data <= v_hoje OR data BETWEEN ini AND fim), false)) AS nao_publicado FROM base
  )
  SELECT c.area_id, c.data,
    CASE WHEN c.conhecido THEN round(COALESCE(h.h, 0)::numeric, 3)::double precision END,
    s.area_id IS NOT NULL, s.natureza,
    CASE WHEN NOT c.conhecido THEN 'desconhecido'
         WHEN c.data > v_hoje THEN 'previsto'
         WHEN c.data >= v_hoje - 45 THEN 'provisorio'
         ELSE 'consolidado' END,
    CASE WHEN c.conhecido AND h.h IS NULL THEN 'sem_periodo' WHEN c.conhecido THEN 'publicado' WHEN c.nao_publicado THEN 'nao_publicado' ELSE 'sem_dados' END,
    CASE WHEN c.nao_publicado AND c.data > c.fim THEN c.ultimo_dia END,
    CASE WHEN c.nao_publicado AND c.data > c.fim THEN round(g.h::numeric, 1)::double precision END
  FROM c
  LEFT JOIN horas h ON h.area_id = c.area_id AND h.data = c.data
  LEFT JOIN serv s ON s.area_id = c.area_id AND s.data = c.data
  LEFT JOIN regime g ON g.area_id = c.area_id;

  GET DIAGNOSTICS n = ROW_COUNT;
  DROP TABLE _ev;
  RETURN n;
END $$;

SELECT gold.atualizar_compesa(a, b)
FROM (SELECT min(janela_ini)::date a, max(janela_fim)::date - 1 b FROM silver.compesa_captura) x
WHERE a IS NOT NULL;

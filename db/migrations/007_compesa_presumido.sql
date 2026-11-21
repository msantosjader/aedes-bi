-- Área contínua sem calendário publicado: presume água, menos as interrupções informadas.
-- Área em rodízio não é presumida, porque alterna dias com e sem água.
ALTER TABLE gold.compesa_area_dia DROP CONSTRAINT compesa_area_dia_situacao_check;
ALTER TABLE gold.compesa_area_dia ADD CONSTRAINT compesa_area_dia_situacao_check
  CHECK (situacao IN ('publicado', 'presumido', 'nao_publicado', 'sem_dados'));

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
  ), interrupcao AS (
    SELECT area_id, data, sum(extract(epoch FROM upper(r) - lower(r))) / 3600 AS h
    FROM (
      SELECT area_id, data, unnest(range_agg(tsrange(GREATEST(inicio, data::timestamp), LEAST(fim, (data + 1)::timestamp)))) AS r
      FROM _ev WHERE tipo = 'servico' GROUP BY area_id, data
    ) u GROUP BY 1, 2
  ), serv AS (
    SELECT area_id, data, string_agg(DISTINCT natureza, '; ') AS natureza
    FROM _ev WHERE tipo = 'servico' GROUP BY 1, 2
  ), base AS (
    SELECT a.area_id, d.data, x.fim AS ultimo_dia, r.data IS NOT NULL AS rede, x.ini, x.fim, g.h AS regime,
      EXISTS (
        SELECT 1 FROM silver.compesa_captura c
        WHERE c.area_id = a.area_id AND c.janela_ini <= d.data::timestamp AND c.janela_fim >= (d.data + 1)::timestamp
      ) AS coberto
    FROM ref.area_compesa a CROSS JOIN dias d
    LEFT JOIN dias_rede r ON r.data = d.data
    LEFT JOIN ext x ON x.area_id = a.area_id
    LEFT JOIN regime g ON g.area_id = a.area_id
  ), c AS (
    SELECT *, (rede AND coberto AND data BETWEEN ini AND fim) AS conhecido,
      (coberto AND data > fim) AS nao_publicado,
      (coberto AND data > fim AND data <= fim + 62 AND regime >= 23.9) AS presumido
    FROM base
  )
  SELECT c.area_id, c.data,
    CASE WHEN c.conhecido THEN round(COALESCE(h.h, 0)::numeric, 3)::double precision
         WHEN c.presumido THEN round(GREATEST(24 - COALESCE(i.h, 0), 0)::numeric, 3)::double precision END,
    s.area_id IS NOT NULL, s.natureza,
    CASE WHEN NOT (c.conhecido OR c.presumido) THEN 'desconhecido'
         WHEN c.data > v_hoje THEN 'previsto'
         WHEN c.data >= v_hoje - 45 THEN 'provisorio'
         ELSE 'consolidado' END,
    CASE WHEN c.conhecido THEN 'publicado' WHEN c.presumido THEN 'presumido'
         WHEN c.nao_publicado THEN 'nao_publicado' ELSE 'sem_dados' END,
    CASE WHEN c.nao_publicado THEN c.ultimo_dia END,
    CASE WHEN c.nao_publicado THEN round(c.regime::numeric, 1)::double precision END
  FROM c
  LEFT JOIN horas h ON h.area_id = c.area_id AND h.data = c.data
  LEFT JOIN interrupcao i ON i.area_id = c.area_id AND i.data = c.data
  LEFT JOIN serv s ON s.area_id = c.area_id AND s.data = c.data;

  GET DIAGNOSTICS n = ROW_COUNT;
  DROP TABLE _ev;
  RETURN n;
END $$;

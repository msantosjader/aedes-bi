CREATE TABLE gold.compesa_area_dia (
  area_id text NOT NULL,
  data date NOT NULL,
  horas_agua double precision,
  manutencao boolean NOT NULL DEFAULT false,
  natureza text,
  status text NOT NULL CHECK (status IN ('consolidado', 'provisorio', 'previsto', 'desconhecido')),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (area_id, data)
);
CREATE INDEX ON gold.compesa_area_dia (data);

-- Só há "0 h de água" entre o primeiro e o último período publicados da área, em dia com calendário na rede.
CREATE FUNCTION gold.atualizar_compesa(p_ini date, p_fim date) RETURNS integer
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

  INSERT INTO gold.compesa_area_dia (area_id, data, horas_agua, manutencao, natureza, status)
  WITH dias AS (
    SELECT g::date AS data FROM generate_series(p_ini::timestamp, p_fim::timestamp, interval '1 day') g
  ), dias_rede AS (
    SELECT DISTINCT data FROM _ev WHERE tipo = 'periodo' AND colapso = 0
  ), ext AS (
    SELECT area_id, min(inicio)::date AS ini, max(fim)::date AS fim
    FROM silver.v_compesa_evento WHERE tipo = 'periodo' AND colapso = 0 GROUP BY 1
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
    SELECT a.area_id, d.data,
      (r.data IS NOT NULL AND x.area_id IS NOT NULL AND d.data BETWEEN x.ini AND x.fim AND EXISTS (
        SELECT 1 FROM silver.compesa_captura c
        WHERE c.area_id = a.area_id AND c.janela_ini <= d.data::timestamp AND c.janela_fim >= (d.data + 1)::timestamp
      )) AS conhecido
    FROM ref.area_compesa a CROSS JOIN dias d
    LEFT JOIN dias_rede r ON r.data = d.data
    LEFT JOIN ext x ON x.area_id = a.area_id
  )
  SELECT b.area_id, b.data,
    CASE WHEN b.conhecido THEN round(COALESCE(h.h, 0)::numeric, 3)::double precision END,
    s.area_id IS NOT NULL, s.natureza,
    CASE WHEN NOT b.conhecido THEN 'desconhecido'
         WHEN b.data > v_hoje THEN 'previsto'
         WHEN b.data >= v_hoje - 45 THEN 'provisorio'
         ELSE 'consolidado' END
  FROM base b
  LEFT JOIN horas h ON h.area_id = b.area_id AND h.data = b.data
  LEFT JOIN serv s ON s.area_id = b.area_id AND s.data = b.data;

  GET DIAGNOSTICS n = ROW_COUNT;
  DROP TABLE _ev;
  RETURN n;
END $$;

CREATE VIEW gold.v_clima_dia AS
  WITH obs AS (
    SELECT ponto, data, chuva_mm, tmax_c, tmin_c, tmed_c, umid_med_pct FROM silver.v_clima_obs
  ), limite AS (
    SELECT ponto, max(data) AS ultimo FROM obs GROUP BY 1
  ), prev AS (
    SELECT DISTINCT ON (p.ponto, p.data) p.ponto, p.data, p.chuva_mm, p.tmax_c, p.tmin_c, p.tmed_c, p.umid_med_pct
    FROM silver.clima_previsao p LEFT JOIN limite l ON l.ponto = p.ponto
    WHERE l.ultimo IS NULL OR p.data > l.ultimo
    ORDER BY p.ponto, p.data, p.emitida_em DESC
  )
  SELECT o.*, CASE WHEN o.data >= (now() AT TIME ZONE 'America/Recife')::date - 15 THEN 'provisorio' ELSE 'consolidado' END AS status
  FROM obs o
  UNION ALL
  SELECT p.*, 'previsto' FROM prev p;

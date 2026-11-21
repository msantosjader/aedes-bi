-- A carga de um território recalcula só as áreas dele.
DROP FUNCTION gold.atualizar_abastecimento(date, date);

CREATE FUNCTION gold.atualizar_abastecimento(p_ini date, p_fim date, p_areas text[] DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
  v_hoje date := (now() AT TIME ZONE 'America/Recife')::date;
BEGIN
  CREATE TEMP TABLE _ev ON COMMIT DROP AS
    SELECT area_id, tipo, inicio, fim, colapso, natureza, g::date AS data
    FROM silver.v_abastecimento_evento e
    CROSS JOIN LATERAL generate_series(
      GREATEST(e.inicio::date, p_ini)::timestamp,
      LEAST((e.fim - interval '1 microsecond')::date, p_fim)::timestamp,
      interval '1 day') g
    WHERE e.fim > e.inicio AND e.inicio < (p_fim + 1)::timestamp AND e.fim > p_ini::timestamp
      AND (p_areas IS NULL OR e.area_id = ANY(p_areas));

  DELETE FROM gold.abastecimento_area_dia
  WHERE data BETWEEN p_ini AND p_fim AND (p_areas IS NULL OR area_id = ANY(p_areas));

  INSERT INTO gold.abastecimento_area_dia (area_id, data, horas_agua, manutencao, natureza, status, situacao, ultimo_dia, ultimo_horas)
  WITH dias AS (
    SELECT g::date AS data FROM generate_series(p_ini::timestamp, p_fim::timestamp, interval '1 day') g
  ), meses AS (
    -- O calendário sai por mês: conta como publicado quando ao menos metade das áreas do município tem período iniciado nele.
    SELECT a.municipio_ibge, date_trunc('month', e.inicio)::date AS mes
    FROM silver.v_abastecimento_evento e JOIN ref.area_abastecimento a USING (area_id)
    WHERE e.tipo = 'periodo' AND e.colapso = 0
    GROUP BY 1, 2
    HAVING count(DISTINCT e.area_id) >= 0.5 * (SELECT count(*) FROM ref.area_abastecimento x WHERE x.municipio_ibge = a.municipio_ibge)
  ), ext AS (
    SELECT area_id, min(inicio)::date AS ini, max(fim)::date AS fim, max(fim) AS fim_ts
    FROM silver.v_abastecimento_evento WHERE tipo = 'periodo' AND colapso = 0 GROUP BY 1
  ), regime AS (
    -- Média de horas por dia nos últimos 28 dias publicados da área.
    SELECT area_id, sum(extract(epoch FROM upper(r) - lower(r))) / 3600 / 28 AS h
    FROM (
      SELECT v.area_id, unnest(range_agg(tsrange(GREATEST(v.inicio, x.fim_ts - interval '28 days'), LEAST(v.fim, x.fim_ts)))) AS r
      FROM silver.v_abastecimento_evento v JOIN ext x USING (area_id)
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
    SELECT a.area_id, d.data, x.fim AS ultimo_dia, m.mes IS NOT NULL AS mes_publicado, hx.h IS NOT NULL AS tem_periodo, x.ini, x.fim,
      EXISTS (
        SELECT 1 FROM silver.abastecimento_captura c
        WHERE c.area_id = a.area_id AND c.janela_ini <= d.data::timestamp AND c.janela_fim >= (d.data + 1)::timestamp
      ) AS coberto
    FROM ref.area_abastecimento a CROSS JOIN dias d
    LEFT JOIN meses m ON m.municipio_ibge = a.municipio_ibge AND m.mes = date_trunc('month', d.data)::date
    LEFT JOIN horas hx ON hx.area_id = a.area_id AND hx.data = d.data
    LEFT JOIN ext x ON x.area_id = a.area_id
    WHERE p_areas IS NULL OR a.area_id = ANY(p_areas)
  ), c AS (
    SELECT *, (coberto AND (mes_publicado OR tem_periodo)) AS conhecido,
      (coberto AND NOT (mes_publicado OR tem_periodo)) AS nao_publicado FROM base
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

ALTER TABLE ops.fila_carga ADD COLUMN tipo text NOT NULL DEFAULT 'historico';
ALTER TABLE ops.fila_carga ADD COLUMN areas text[] NOT NULL DEFAULT '{}';
ALTER TABLE ops.fila_carga DROP CONSTRAINT fila_carga_bloco_key;
ALTER TABLE ops.fila_carga ADD CONSTRAINT fila_carga_bloco_key
  UNIQUE (fonte, etapa_id, municipios, inicio, fim, tipo, areas);

-- Recalcula somente as áreas atendidas, sem apagar a conferência de outros territórios.
CREATE FUNCTION gold.atualizar_conferencia(p_areas text[]) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  DELETE FROM gold.abastecimento_conferencia_mes WHERE area_id = ANY(p_areas);
  INSERT INTO gold.abastecimento_conferencia_mes (area_id, ano, mes, dias_comparados, dias_divergentes, resultado)
  SELECT area_id, extract(year FROM data)::int, extract(month FROM data)::int, count(*),
    count(*) FILTER (WHERE abs(calendario - relatorio) > 1),
    CASE WHEN count(*) FILTER (WHERE abs(calendario - relatorio) > 1) > 0 THEN 'contradiz' ELSE 'confirma' END
  FROM (
    SELECT g.area_id, g.data, g.horas_agua AS calendario,
      CASE WHEN r.tem_agua = 0 THEN 0 ELSE r.horas::double precision END AS relatorio
    FROM gold.abastecimento_area_dia g
    JOIN silver.v_abastecimento_relatorio_dia r USING (area_id, data)
    WHERE g.horas_agua IS NOT NULL AND g.area_id = ANY(p_areas)
  ) x WHERE relatorio IS NOT NULL GROUP BY 1, 2, 3;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

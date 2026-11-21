-- Conferência mensal: calendário x relatório da Compesa, dia a dia. Diferença acima de 1 h conta como divergência.
CREATE TABLE gold.compesa_conferencia_mes (
  area_id text NOT NULL,
  ano integer NOT NULL,
  mes integer NOT NULL,
  dias_comparados integer NOT NULL,
  dias_divergentes integer NOT NULL,
  resultado text NOT NULL CHECK (resultado IN ('confirma', 'contradiz')),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (area_id, ano, mes)
);
CREATE INDEX ON gold.compesa_conferencia_mes (ano, mes);

CREATE FUNCTION gold.atualizar_conferencia() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM gold.compesa_conferencia_mes;
  INSERT INTO gold.compesa_conferencia_mes (area_id, ano, mes, dias_comparados, dias_divergentes, resultado)
  SELECT area_id, extract(year FROM data)::int, extract(month FROM data)::int, count(*),
    count(*) FILTER (WHERE abs(calendario - relatorio) > 1),
    CASE WHEN count(*) FILTER (WHERE abs(calendario - relatorio) > 1) > 0 THEN 'contradiz' ELSE 'confirma' END
  FROM (
    SELECT g.area_id, g.data, g.horas_agua AS calendario,
      CASE WHEN r.tem_agua = 0 THEN 0 ELSE r.horas::double precision END AS relatorio
    FROM gold.compesa_area_dia g
    JOIN silver.v_compesa_relatorio_dia r USING (area_id, data)
    WHERE g.horas_agua IS NOT NULL
  ) x
  WHERE relatorio IS NOT NULL
  GROUP BY 1, 2, 3;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

SELECT gold.atualizar_conferencia();

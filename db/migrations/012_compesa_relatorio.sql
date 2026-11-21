-- Relatório mensal de abastecimento da Compesa (tabela Abast_Relatorio). Só acrescenta versões.
CREATE TABLE silver.compesa_relatorio_versao (
  area_id text NOT NULL,
  ano integer NOT NULL,
  mes integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  capturado_em timestamptz NOT NULL,
  hash text NOT NULL,
  dias_com_agua integer,
  dias_sem_agua integer,
  horas_com_agua double precision,
  horas_sem_agua double precision,
  horas_interrupcao double precision,
  regime_dias text,
  regime_horas text,
  dados jsonb NOT NULL,
  ingestao_id bigint REFERENCES ops.ingestao (id),
  PRIMARY KEY (area_id, ano, mes, capturado_em)
);
CREATE INDEX ON silver.compesa_relatorio_versao (ano, mes);

CREATE VIEW silver.v_compesa_relatorio AS
  SELECT DISTINCT ON (area_id, ano, mes) * FROM silver.compesa_relatorio_versao
  ORDER BY area_id, ano, mes, capturado_em DESC;

-- Horas por dia segundo o relatório, para comparar com o calendário dia a dia.
CREATE VIEW silver.v_compesa_relatorio_dia AS
  SELECT r.area_id, make_date(r.ano, r.mes, d.dia::int) AS data,
    NULLIF(trim(d.flag), '')::numeric AS tem_agua,
    NULLIF(trim(h.horas), '')::numeric AS horas
  FROM silver.v_compesa_relatorio r
  CROSS JOIN LATERAL unnest(string_to_array(r.regime_dias, ',')) WITH ORDINALITY AS d(flag, dia)
  LEFT JOIN LATERAL unnest(string_to_array(r.regime_horas, ',')) WITH ORDINALITY AS h(horas, dia) ON h.dia = d.dia
  WHERE d.dia <= extract(day FROM (make_date(r.ano, r.mes, 1) + interval '1 month - 1 day'));

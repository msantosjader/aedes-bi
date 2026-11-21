-- A superfície APAC permanece independente do motor; o modelo cobre cada
-- hexágono-dia sem superfície, sem inventar um valor quando não há dados.
CREATE VIEW gold.v_chuva_hexagono_dia AS
  SELECT d.celula_id, d.data, d.chuva_mm, 'apac'::text AS origem,
         'consolidado'::text AS status
  FROM gold.chuva_celula_dia d
  UNION ALL
  SELECT h.celula_id, h.data, h.chuva_mm, 'modelo'::text AS origem, h.status
  FROM gold.v_clima_hexagono_dia h
  WHERE h.chuva_mm IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM gold.chuva_celula_dia d
                    WHERE d.celula_id = h.celula_id AND d.data = h.data);

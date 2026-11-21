CREATE OR REPLACE VIEW gold.v_clima_dia AS
  SELECT ponto, data, chuva_mm, tmax_c, tmin_c, tmed_c, umid_med_pct,
         CASE WHEN previsto THEN 'previsto' ELSE 'consolidado' END AS status,
         municipio_ibge, fonte, modelo, lat_grade, lon_grade, capturado_em
  FROM gold.clima_dia;

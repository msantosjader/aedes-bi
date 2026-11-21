-- Municípios sem recorte de 20 km suficientemente grande preservam cobertura
-- com um ponto representativo municipal, sem iniciar qualquer coleta.
INSERT INTO ref.ponto_clima (id, lat, lon, tipo, area, peso, municipio_ibge, fonte_id, codigo_externo)
SELECT 'mun_' || m.ibge,
       ST_Y(ST_PointOnSurface(m.geom)), ST_X(ST_PointOnSurface(m.geom)), 'terra', m.geom, 1,
       m.ibge, 'openmeteo', 'mun_' || m.ibge
FROM ref.municipio m
WHERE m.uf = 'PE' AND m.ibge <> '2611606' AND m.geom IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ref.ponto_clima p
                  WHERE p.municipio_ibge = m.ibge AND p.tipo = 'terra_20km')
ON CONFLICT (id) DO NOTHING;

SELECT ref.atualizar_grade_ponto_clima(ibge)
FROM ref.municipio WHERE uf = 'PE';

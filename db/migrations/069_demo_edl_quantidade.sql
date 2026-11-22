-- Quantidade de EDLs encontrada na visita de campo. Fica em demo e não altera o cadastro em vig.
ALTER TABLE demo.edl_visita
  ADD COLUMN quantidade_encontrada integer CHECK (quantidade_encontrada BETWEEN 0 AND 999);

CREATE OR REPLACE VIEW demo.v_edl AS
SELECT e.id, e.codigo, e.categoria, e.tipo_local, e.bairro_id, COALESCE(b.nome_exibicao, initcap(b.nome)) bairro, d.nome ds,
       COALESCE(q.quantidade_encontrada, e.quantidade_atual) quantidade, v.endereco, v.numero, round(ST_Y(v.geom)::numeric, 6) lat, round(ST_X(v.geom)::numeric, 6) lon,
       r.ocorrido_em ultima_visita, r.agua, r.tela_trocada, t.ocorrido_em ultima_tentativa, t.resultado ultimo_resultado,
       e.quantidade_atual quantidade_cadastro
FROM vig.edl_ponto e
JOIN vig.edl_instalacao i ON i.edl_ponto_id = e.id AND i.fim IS NULL
JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente
JOIN ref.distrito_sanitario d ON d.id = e.distrito_id
LEFT JOIN ref.bairro b ON b.id = e.bairro_id
LEFT JOIN LATERAL (SELECT x.ocorrido_em, x.agua, x.tela_trocada FROM demo.edl_visita x WHERE x.edl_ponto_id = e.id AND x.resultado = 'realizada' ORDER BY x.ocorrido_em DESC, x.id LIMIT 1) r ON true
LEFT JOIN LATERAL (SELECT x.ocorrido_em, x.resultado FROM demo.edl_visita x WHERE x.edl_ponto_id = e.id ORDER BY x.ocorrido_em DESC, x.id LIMIT 1) t ON true
LEFT JOIN LATERAL (SELECT x.quantidade_encontrada FROM demo.edl_visita x WHERE x.edl_ponto_id = e.id AND x.resultado = 'realizada' AND x.quantidade_encontrada IS NOT NULL ORDER BY x.ocorrido_em DESC, x.id LIMIT 1) q ON true
WHERE e.ativa AND e.municipio_ibge = '2611606';

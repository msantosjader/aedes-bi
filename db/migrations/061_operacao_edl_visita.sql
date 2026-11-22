-- Visitas às EDLs registradas pelo campo (O66). Não há prazo obrigatório: guarda quando a visita ocorreu.
CREATE TABLE demo.edl_visita (
  id uuid PRIMARY KEY,
  edl_ponto_id integer NOT NULL REFERENCES vig.edl_ponto (id),
  ocorrido_em timestamptz NOT NULL,
  recebido_em timestamptz NOT NULL DEFAULT now(),
  resultado text NOT NULL CHECK (resultado IN ('realizada', 'fechado', 'recusado', 'nao_localizada')),
  agua text CHECK (agua IN ('ok', 'baixa', 'seca')),
  tela_trocada boolean,
  observacao text
);
CREATE INDEX ON demo.edl_visita (edl_ponto_id, ocorrido_em DESC);
CREATE TRIGGER edl_visita_so_inclui BEFORE UPDATE OR DELETE ON demo.edl_visita
  FOR EACH ROW EXECUTE FUNCTION demo.bloquear_alteracao();

CREATE VIEW demo.v_edl AS
SELECT e.id, e.codigo, e.categoria, e.tipo_local, e.bairro_id, COALESCE(b.nome_exibicao, initcap(b.nome)) bairro, d.nome ds,
       e.quantidade_atual quantidade, v.endereco, v.numero, round(ST_Y(v.geom)::numeric, 6) lat, round(ST_X(v.geom)::numeric, 6) lon,
       r.ocorrido_em ultima_visita, r.agua, r.tela_trocada, t.ocorrido_em ultima_tentativa, t.resultado ultimo_resultado
FROM vig.edl_ponto e
JOIN vig.edl_instalacao i ON i.edl_ponto_id = e.id AND i.fim IS NULL
JOIN vig.local_versao v ON v.local_id = i.local_id AND v.vigente
JOIN ref.distrito_sanitario d ON d.id = e.distrito_id
LEFT JOIN ref.bairro b ON b.id = e.bairro_id
LEFT JOIN LATERAL (SELECT * FROM demo.edl_visita x WHERE x.edl_ponto_id = e.id AND x.resultado = 'realizada' ORDER BY x.ocorrido_em DESC, x.id LIMIT 1) r ON true
LEFT JOIN LATERAL (SELECT * FROM demo.edl_visita x WHERE x.edl_ponto_id = e.id ORDER BY x.ocorrido_em DESC, x.id LIMIT 1) t ON true
WHERE e.ativa AND e.municipio_ibge = '2611606';

-- Correção e mudança de local no reprocessamento das ovitrampas (O42).
-- Mudança registrada depois do fato leva para o novo local só as palhetas instaladas a partir da data.
CREATE OR REPLACE FUNCTION vig.mudar_local_armadilha(
  p_armadilha_id integer, p_data date, p_precisao text, p_dados jsonb, p_motivo text, p_autor text,
  p_fonte text, p_confianca text, p_procedencia jsonb DEFAULT '{}'
) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  v_municipio text;
  v_atual vig.armadilha_instalacao;
  v_local integer;
  v_id integer;
BEGIN
  IF p_data IS NULL OR nullif(btrim(p_motivo), '') IS NULL OR nullif(btrim(p_autor), '') IS NULL THEN
    RAISE EXCEPTION 'Mudança de local exige data, motivo e autor';
  END IF;
  SELECT municipio_ibge INTO v_municipio FROM vig.armadilha WHERE id = p_armadilha_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Armadilha % não encontrada', p_armadilha_id;
  END IF;
  SELECT * INTO v_atual FROM vig.armadilha_instalacao WHERE armadilha_id = p_armadilha_id AND fim IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A armadilha não tem instalação aberta';
  END IF;
  IF v_atual.inicio IS NOT NULL AND p_data <= v_atual.inicio THEN
    RAISE EXCEPTION 'A mudança deve ser posterior ao início da instalação atual';
  END IF;

  v_local := vig.criar_local(v_municipio, 'ovitrampa', p_dados, p_fonte, p_confianca, p_procedencia, p_autor, p_motivo);
  UPDATE vig.armadilha_instalacao SET fim = p_data WHERE id = v_atual.id;
  INSERT INTO vig.armadilha_instalacao (armadilha_id, local_id, inicio, precisao_data, motivo, autor)
  VALUES (p_armadilha_id, v_local, p_data, p_precisao, p_motivo, p_autor)
  RETURNING id INTO v_id;
  UPDATE vig.palheta p SET instalacao_id = v_id, atualizado_em = now()
  FROM vig.ciclo c
  WHERE c.id = p.ciclo_id AND p.instalacao_id = v_atual.id AND c.instalacao_prevista >= p_data;
  RETURN v_id;
END $$;

-- Local sem bairro usa o polígono que contém o ponto. Assim, uma correção não tira palhetas dos indicadores.
CREATE OR REPLACE VIEW gold.v_ovt_local_hexagono AS
SELECT i.local_id, h.celula_id, COALESCE(h.origem, 'sem_hexagono') AS origem, h.distancia_m, bp.id AS bairro_poligono
FROM (SELECT DISTINCT local_id FROM vig.armadilha_instalacao) i
JOIN vig.local l ON l.id = i.local_id
JOIN vig.local_versao lv ON lv.local_id = i.local_id AND lv.vigente
LEFT JOIN LATERAL (
  SELECT x.celula_id, x.origem, x.distancia_m
  FROM (
    SELECT g.id AS celula_id, CASE WHEN ST_Covers(g.geom, lv.geom) THEN 'contido' ELSE 'proximo' END AS origem,
           ST_Distance(g.geom::geography, lv.geom::geography) AS distancia_m
    FROM ref.grade_chuva g
    WHERE g.municipio_ibge = l.municipio_ibge
    ORDER BY g.geom <-> lv.geom, g.id
    LIMIT 1
  ) x
  WHERE x.distancia_m <= 250
) h ON true
LEFT JOIN LATERAL (
  SELECT b.id FROM ref.bairro b
  WHERE lv.bairro_id IS NULL AND lv.geom IS NOT NULL AND b.municipio_ibge = l.municipio_ibge AND ST_Covers(b.geom, lv.geom)
  ORDER BY b.id
  LIMIT 1
) bp ON true;

CREATE OR REPLACE VIEW gold.v_ovt_palheta_origem AS
SELECT pi.palheta_id, a.municipio_ibge, pi.ciclo_id, c.ano, c.numero AS ciclo, pi.armadilha_id, a.codigo,
       b.distrito_id, b.id AS bairro_id, d.data AS data_coleta, d.confianca_data, pi.situacao, pi.recuperada,
       pi.versao_leitura, pi.n_ovos, pi.examinada, pi.positiva,
       CASE WHEN pi.examinada THEN pi.n_ovos END AS ovos_indicador,
       CASE WHEN pi.examinada THEN NULL
            WHEN pi.recuperada AND pi.leitura_id IS NOT NULL THEN 'recuperada_com_contagem'
            WHEN pi.recuperada THEN 'recuperada_sem_contagem'
            WHEN pi.situacao = 'sem_acesso' THEN 'sem_acesso'
            WHEN pi.situacao = 'ovt_extraviada' THEN 'extraviada'
            ELSE 'sem_informacao' END AS motivo_fora,
       h.celula_id, h.origem AS origem_hexagono
FROM vig.palheta_indicador pi
JOIN vig.armadilha a ON a.id = pi.armadilha_id
JOIN vig.ciclo c ON c.id = pi.ciclo_id
JOIN vig.armadilha_instalacao i ON i.id = pi.instalacao_id
JOIN vig.local_versao lv ON lv.local_id = i.local_id AND lv.vigente
JOIN gold.v_ovt_local_hexagono h ON h.local_id = i.local_id
JOIN ref.bairro b ON b.id = COALESCE(lv.bairro_id, h.bairro_poligono, a.bairro_id)
LEFT JOIN LATERAL (
  SELECT v.data, v.confianca_data
  FROM vig.visita v
  WHERE v.palheta_id = pi.palheta_id AND v.tipo = CASE WHEN pi.recuperada THEN 'recuperacao' ELSE 'coleta' END
  ORDER BY v.sequencia DESC
  LIMIT 1
) d ON true;

COMMENT ON COLUMN vig.ciclo.versao_publicada IS
  'Sobe quando o conteúdo publicado das palhetas do ciclo muda, por exemplo após correção de local.';

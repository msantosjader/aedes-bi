-- O prazo de manutenção agora é opcional e calculado pelo app. A consulta deixa de carregar a regra fixa de 30 dias.
DROP VIEW vig.edl_ponto_operacao;

CREATE VIEW vig.edl_ponto_operacao AS
SELECT p.id AS edl_ponto_id, p.codigo, p.municipio_ibge, p.distrito_id, p.bairro_id,
       p.categoria, p.nome_local, p.ativa, p.ativado_em, p.quantidade_informada,
       p.quantidade_atual, p.quantidade_atualizada_em,
       v.data AS ultima_visita, v.quantidade_total AS quantidade_na_ultima_visita,
       v.quantidade_ativa AS quantidade_ativa_na_ultima_visita,
       m.data AS ultima_manutencao
FROM vig.edl_ponto p
LEFT JOIN LATERAL (
  SELECT x.data, x.quantidade_total, x.quantidade_ativa
  FROM vig.edl_visita x
  WHERE x.edl_ponto_id = p.id AND x.resultado = 'realizada'
  ORDER BY x.data DESC, x.id DESC
  LIMIT 1
) v ON true
LEFT JOIN LATERAL (
  SELECT x.data
  FROM vig.edl_visita x
  WHERE x.edl_ponto_id = p.id AND x.tipo = 'manutencao' AND x.resultado = 'realizada'
  ORDER BY x.data DESC, x.id DESC
  LIMIT 1
) m ON true;

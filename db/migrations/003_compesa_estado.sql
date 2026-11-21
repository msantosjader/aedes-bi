-- Calendário atual: um evento vale até uma captura mais nova, com mudança, cobrir sua janela.
CREATE VIEW silver.v_compesa_evento AS
  SELECT e.captura_id, e.area_id, e.tipo, e.inicio, e.fim, e.colapso, e.natureza, c.capturado_em
  FROM silver.compesa_evento e
  JOIN silver.compesa_captura c ON c.id = e.captura_id
  WHERE NOT EXISTS (
    SELECT 1 FROM silver.compesa_captura n
    WHERE n.area_id = c.area_id
      AND n.mudou
      AND (n.capturado_em, n.id) > (c.capturado_em, c.id)
      AND e.inicio < n.janela_fim
      AND e.fim >= n.janela_ini
  );

CREATE INDEX compesa_captura_mudou ON silver.compesa_captura (area_id, capturado_em, id) WHERE mudou;

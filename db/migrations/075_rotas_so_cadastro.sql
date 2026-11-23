-- As rotas valem só para as armadilhas do cadastro. Armadilhas de teste da demonstração ficam de fora.
DELETE FROM demo.rota r USING demo.armadilha a WHERE a.id = r.armadilha_id AND a.vig_armadilha_id IS NULL;
DELETE FROM demo.rota_substituicao r USING demo.armadilha a WHERE a.id = r.armadilha_id AND a.vig_armadilha_id IS NULL;

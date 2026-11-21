-- Carga isolada para validar e publicar a saída do motor PySpark.
CREATE UNLOGGED TABLE gold.abastecimento_area_dia_carga (
  LIKE gold.abastecimento_area_dia INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES
);

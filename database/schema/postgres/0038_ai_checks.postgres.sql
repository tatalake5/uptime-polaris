ALTER TABLE ai_models ADD COLUMN input_price_per_million DOUBLE PRECISION CHECK (input_price_per_million BETWEEN 0 AND 1000000);
ALTER TABLE ai_models ADD COLUMN output_price_per_million DOUBLE PRECISION CHECK (output_price_per_million BETWEEN 0 AND 1000000);

ALTER TABLE ai_models ADD COLUMN input_price_per_million REAL CHECK (input_price_per_million BETWEEN 0 AND 1000000);
ALTER TABLE ai_models ADD COLUMN output_price_per_million REAL CHECK (output_price_per_million BETWEEN 0 AND 1000000);

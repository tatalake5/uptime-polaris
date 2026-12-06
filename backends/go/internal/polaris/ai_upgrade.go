package polaris

import "context"

func (s *Store) upgradeAIPricing(ctx context.Context) error {
	return s.mutateDomain(ctx, domainAI, func(tx *transaction) error {
		models, err := tx.list("ai_model")
		if err != nil {
			return err
		}
		for _, model := range models {
			changed := false
			for _, key := range []string{"inputPricePerMillion", "outputPricePerMillion"} {
				if _, present := model[key]; !present {
					model[key] = nil
					changed = true
				}
			}
			if changed {
				if err := tx.put("ai_model", str(model, "id"), model); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func (s *Store) upgradeAICheckRevisions(ctx context.Context) error {
	return s.mutateDomain(ctx, domainAI, func(tx *transaction) error {
		for _, kind := range []string{"ai_channel", "ai_model"} {
			rows, err := tx.list(kind)
			if err != nil {
				return err
			}
			for _, row := range rows {
				if _, present := row["checkRevision"]; present {
					continue
				}
				row["checkRevision"] = row["revision"]
				if err = tx.put(kind, str(row, "id"), row); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

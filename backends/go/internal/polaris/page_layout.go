package polaris

import "net/http"

const themeOptionsMaxBytes = 4 * 1024 * 1024

func themeOptionsSize(value any) int {
	return len(encode(value))
}

func (a *App) panelLayoutRoutes() {
	a.route("GET /api/admin/panel-layouts", false, func(w http.ResponseWriter, r *http.Request) error {
		stored, err := a.store.get(r.Context(), "config", "admin_panel_layouts")
		if err != nil {
			return err
		}
		if stored == nil {
			stored = Object{"layouts": Object{}}
		}
		respond(w, 200, stored)
		return nil
	})
	a.route("PUT /api/admin/panel-layouts", false, func(w http.ResponseWriter, r *http.Request) error {
		input, err := body(r)
		if err != nil {
			return failure("invalid_panel_layout", 400)
		}
		layouts, err := validatePanelLayouts(input)
		if err != nil {
			return err
		}
		stored := Object{"layouts": layouts}
		if err := a.store.put(r.Context(), "config", "admin_panel_layouts", stored); err != nil {
			return err
		}
		respond(w, 200, stored)
		return nil
	})
}

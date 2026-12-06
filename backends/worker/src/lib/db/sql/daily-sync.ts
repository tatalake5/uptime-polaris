export const dailySyncSQL = {
  d1: `INSERT INTO live_state(id,json,updated_at) VALUES('sync-meta',?1,?2)
    ON CONFLICT(id) DO UPDATE SET json=excluded.json,updated_at=excluded.updated_at
    WHERE COALESCE(json_extract(live_state.json,'$.day'),'')<>?3
      AND COALESCE(json_extract(live_state.json,'$.retryAt'),0)<=?4`,
  postgres: `INSERT INTO live_state(id,json,updated_at) VALUES('sync-meta',$1,$2)
    ON CONFLICT(id) DO UPDATE SET json=excluded.json,updated_at=excluded.updated_at
    WHERE COALESCE(live_state.json::jsonb->>'day','')<>$3
      AND COALESCE((live_state.json::jsonb->>'retryAt')::bigint,0)<=$4`,
};

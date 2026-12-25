-- RÜCKWEG zu ENTWURF 0101 · entfernt nur den Index, keine Daten. Ohne Transaktion ausführen.
drop index concurrently if exists public.live_room_metrics_market_measured_at_id_idx;

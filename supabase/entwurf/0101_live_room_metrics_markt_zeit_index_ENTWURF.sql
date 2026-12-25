-- ENTWURF 0101 (Nummer vergeben durch 00 am 25.12.). NICHT EINGESPIELT, Einspielen nur nach Nesips direktem Ja.
-- Index für die Scout-Messwerte (LOGINHANDY-2316 / A1-Keyset, 03+21).
--
-- Abfrage (lib/scout/project-bindings.ts, readKeyset): market = ? AND measured_at >= jetzt - 2 h
-- AND id > Cursor ORDER BY id LIMIT 1000. Heute (Produktion, EXPLAIN 25.12.) läuft sie über den
-- eindeutigen Index (market, room_id, source, measured_at): measured_at steht dort hinten, deshalb
-- werden alle Messwerte des Markts durchlaufen, nicht nur das 2-h-Fenster. Mit wachsender Tabelle
-- (keine Löschfrist) wird jede Seite langsamer.
-- Neu: Index (market, measured_at, id). Grenzt auf das Zeitfenster ein; die Treffer des Fensters
-- werden danach nach id sortiert (kleines Fenster, daher günstig). Ein Index (market, id, ...) würde
-- dagegen alte Messwerte mitlaufen lassen. Kein Löschen, keine Datenänderung, sonst kein Schemawechsel.
-- Aufwand: zusätzlicher Indexeintrag je neuem Messwert, geschätzt wenige MiB (nicht gemessen).
--
-- WICHTIG: CREATE INDEX CONCURRENTLY darf NICHT in einer Transaktion laufen (kein begin/commit,
-- nicht über apply_migration mit Transaktionsklammer). Normale Schreibvorgänge laufen weiter,
-- gleichzeitige DDL auf der Tabelle wartet. Die beiden Anweisungen einzeln nacheinander ausführen.
-- Scheitert der Aufbau, bleibt ein ungültiger Index zurück. IF NOT EXISTS repariert ihn NICHT;
-- die Prüfung unten bricht dann ab: Rückweg ausführen und diese Datei erneut starten.
create index concurrently if not exists live_room_metrics_market_measured_at_id_idx
  on public.live_room_metrics (market, measured_at, id);

-- Nachprüfung: Index vorhanden, gültig, bereit und mit genau dieser Definition.
do $$
declare v record;
begin
  select i.indisvalid, i.indisready, pg_get_indexdef(i.indexrelid) as def into v
    from pg_index i where i.indexrelid = to_regclass('public.live_room_metrics_market_measured_at_id_idx');
  if not found then
    raise exception '0101: Index fehlt';
  end if;
  if not (v.indisvalid and v.indisready) then
    raise exception '0101: Index ungueltig, Rueckweg ausfuehren und neu starten';
  end if;
  if v.def <> 'CREATE INDEX live_room_metrics_market_measured_at_id_idx ON public.live_room_metrics USING btree (market, measured_at, id)' then
    raise exception '0101: abweichende Indexdefinition: %', v.def;
  end if;
end $$;

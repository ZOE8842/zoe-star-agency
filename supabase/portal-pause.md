# Portalpause · Ablauf

Zwei Ebenen, beide nötig:

| Ebene | Schalter | Wirkt auf |
|---|---|---|
| App | Vercel-Variable `ZOE_ADMIN_ONLY` (alles außer `false` = Pause) | Seiten, Direktlinks, `/api/*`, Server Actions, Portal-Links |
| Datenbank | `public.portal_settings.admin_only` | direkter Supabase-Zugriff, Realtime, Storage |

Wer während der Pause hinein darf, steht nur an einer Stelle:
`public.portal_settings.admin_ids`. Zugelassen ist ein Konto, wenn es dort
steht **und** die Rolle `admin` hat. Die App fragt dafür die Funktion
`public.portal_is_allowed_admin()` ab.

## Einschalten (Reihenfolge einhalten)

1. Migration `0064` einspielen (falls noch offen), dann `0066`. Beides ändert
   noch nichts am Verhalten.
2. Admin-Konto eintragen, Pause in der Datenbank noch aus:
   ```sql
   update public.portal_settings
      set admin_ids = array['<UUID>']::uuid[], updated_at = now();
   ```
3. App mit Pause bereitstellen (`ZOE_ADMIN_ONLY` nicht gesetzt oder ungleich
   `false`). Ohne Schritt 1 und 2 käme jetzt niemand mehr hinein, auch der
   Admin nicht.
4. Datenbank-Pause einschalten:
   ```sql
   update public.portal_settings set admin_only = true, updated_at = now();
   ```

## Ausschalten

1. ```sql
   update public.portal_settings set admin_only = false, updated_at = now();
   ```
2. In Vercel `ZOE_ADMIN_ONLY=false` setzen und neu bereitstellen.

Erst die Datenbank, dann die App: sonst sehen Creator kurz ein leeres Portal.

## Stand prüfen

```sql
select admin_only, cardinality(admin_ids) as freigegebene_admins, updated_at
  from public.portal_settings;
```

## Rückbau (nur falls die Pause ganz entfernt werden soll)

```sql
do $$
declare t record;
begin
  for t in select schemaname, tablename from pg_policies where policyname = 'portal_pause_gate' loop
    execute format('drop policy portal_pause_gate on %I.%I', t.schemaname, t.tablename);
  end loop;
end $$;
drop function if exists public.portal_access_ok();
drop function if exists public.portal_is_allowed_admin();
drop table if exists public.portal_settings;
```
Vorher die App auf einen Stand ohne Pause zurücksetzen, sonst schlägt die
Abfrage `portal_is_allowed_admin` fehl und die App sperrt alle aus.

## Neue Tabellen

Tabellen, die nach `0066` entstehen, haben die Sperr-Policy nicht. Den
`do $$ ... $$`-Block aus `0066` (Abschnitt 3) dann erneut ausführen.

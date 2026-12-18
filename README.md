# UndercrownBros. Clankrieg-Tracker

Website, die zeigt, wer im Clankrieg genug Punkte (Ruhm) holt. Wer nach einer
Kriegswoche unter dem Ziel liegt, bekommt eine Mahnung. Eine zweite Mahnung
innerhalb des eingestellten Zeitraums heißt: raus.

- Die Daten kommen jede halbe Stunde automatisch aus der offiziellen Clash-Royale-API
  (über den RoyaleAPI-Proxy, IP `45.79.218.79` muss am API-Schlüssel erlaubt sein).
- Regeln stehen in `settings.json` und lassen sich im Admin-Bereich (`admin.html`) ändern.
- GitHub-Secrets: `CR_API_KEY` (Pflicht), `DISCORD_WEBHOOK` (optional, schickt neue Mahnungen in einen Discord-Kanal).
- Tests: `node --test scripts/compute.test.mjs`

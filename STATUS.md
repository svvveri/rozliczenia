# Status migracji — 2026-12-23

- Przygotowana samodzielna webowa wersja Rozliczeń Veri oparta o oryginalny interfejs.
- Kod (bez kartotek, kwot i treści backupów) trafia do osobnego repozytorium (publiczne na życzenie właściciela, tylko kod).
- Import oryginalnej kopii: 42 sumy SHA-256, 40 dokumentów, 14 klientów i 154 pozycje zweryfikowane.
- Test logiki danych w Node: PASS. Brak testów prawdziwego Google OAuth, Drive i iPhone.
- Następny krok: GitHub Pages (main, katalog `/docs`, sam kod), osobny klient Google OAuth, test na kontach/danych demonstracyjnych, świeży eksport i import produkcyjny.
- Google Calendar niepodłączony; istniejące powiązania pozostają w źródłowej kopii. Stara aplikacja pozostaje nietknięta.

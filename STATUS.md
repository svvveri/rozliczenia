# Status migracji — 2026-12-23

- Przygotowana samodzielna webowa wersja Rozliczeń Veri oparta o oryginalny interfejs.
- Kod (bez kartotek, kwot i treści backupów) trafia do osobnego repozytorium (publiczne na życzenie właściciela, tylko kod).
- Import oryginalnej kopii: 42 sumy SHA-256, 40 dokumentów, 14 klientów i 154 pozycje zweryfikowane.
- Test logiki danych w Node: PASS. Brak testów prawdziwego Google OAuth, Drive i iPhone.
- Właściciel skonfigurował GitHub Pages (main, `/docs`) oraz osobny projekt Google z Drive API i klientem OAuth w trybie Testing. Publiczny Client ID dodany do konfiguracji. Wdrożenie i autoryzacja nadal wymagają sprawdzenia.
- Następny krok: sprawdzenie logowania i zapisu na danych demonstracyjnych, świeży eksport oraz import produkcyjny po potwierdzeniu działania na iPhonie i Macu.
- Google Calendar niepodłączony; istniejące powiązania pozostają w źródłowej kopii. Stara aplikacja pozostaje nietknięta.

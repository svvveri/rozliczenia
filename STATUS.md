# Status migracji — 2026-12-24

- Niezależna webowa wersja Rozliczeń Veri oparta o oryginalny interfejs. Hosting GitHub Pages (main, `/docs`), osobny projekt Google z Drive API i klientem OAuth w trybie Testing.
- Repozytorium publiczne na życzenie właściciela, tylko kod. Dane i pliki importu nie trafiają do GitHuba.
- Oryginalny pełny backup zweryfikowany; wszystkie 42 sumy SHA-256 zgodne. Przygotowany plik migracyjny przeszedł walidację, nie zmieniono treści dokumentów.
- Właściciel potwierdził udane logowanie, import i działanie aplikacji oraz dodanie jej na ekran główny iPhone'a.
- Niezależny odczyt metadanych Google Drive potwierdził, że folder danych istnieje, zawiera dwie wersje JSON, a folder i pliki nie są udostępnione. Treści wersji nie udało się odczytać przez konektor, więc nie potwierdzono ponownie ich zgodności rekord po rekordzie. 
- Test logiki danych w Node: PASS. Właściciel powinien sprawdzić synchronizację iPhone–Mac po zwykłym zapisie i zachować oryginalne kopie poza aplikacją.
- Google Calendar niepodłączony; istniejące powiązania pozostają w źródłowej kopii. Stara aplikacja pozostaje nietknięta do czasu potwierdzenia pełnej zgodności i funkcji kalendarza.

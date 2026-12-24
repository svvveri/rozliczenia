# Status migracji — 2026-12-24

- Niezależna webowa wersja Rozliczeń Veri oparta o oryginalny interfejs. Hosting GitHub Pages (main, `/docs`), osobny projekt Google z Drive API i klientem OAuth w trybie Testing.
- Repozytorium publiczne na życzenie właściciela, tylko kod. Dane i pliki importu nie trafiają do GitHuba.
- Oryginalny pełny backup zweryfikowany; wszystkie 42 sumy SHA-256 zgodne. Przygotowany plik migracyjny przeszedł walidację, nie zmieniono treści dokumentów.
- Właściciel potwierdził udane logowanie, import i działanie aplikacji oraz dodanie jej na ekran główny iPhone'a.
- Niezależny odczyt metadanych Google Drive potwierdził, że folder danych istnieje, zawiera dwie wersje JSON, a folder i pliki nie są udostępnione. Treści wersji nie udało się odczytać przez konektor, więc nie potwierdzono ponownie ich zgodności rekord po rekordzie. 
- Test logiki danych w Node: PASS. Właściciel powinien sprawdzić synchronizację iPhone–Mac po zwykłym zapisie i zachować oryginalne kopie poza aplikacją.
- Google Calendar: dodano adapter bez zależności od Claude, ograniczenie do kalendarzy studia i odczyt udostępnionego kalendarza Inspiracji. Wszystkie 33 aktywne powiązania w kopii pasują do rozpoznanych kalendarzy. Nie zmieniono danych ani wydarzeń. Testy Node: PASS. Do wykonania: aktywacja API, zakresy OAuth, ponowne logowanie, weryfikacja rzeczywistego odczytu i kontrolowany test zapisu. Stara aplikacja pozostaje nietknięta.

- Właściciel potwierdził uruchomienie Google Calendar API, konfigurację zakresów OAuth, wyświetlanie wydarzeń oraz działanie integracji po teście dodania, zmiany i usunięcia sesji (potwierdzenie użytkownika, nie niezależny odczyt logów). Migracja funkcjonalna Rozliczeń zakończona na podstawie testu użytkownika. Zalecane pozostawienie niezależnych kopii i okresowe eksporty. Nie usuwano starej bazy ani aplikacji.

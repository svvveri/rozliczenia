# Status migracji — 2026-12-24

- Niezależna webowa wersja Rozliczeń Veri oparta o oryginalny interfejs. Hosting GitHub Pages (main, `/docs`), osobny projekt Google z Drive API i klientem OAuth w trybie Testing.
- Repozytorium publiczne na życzenie właściciela, tylko kod. Dane i pliki importu nie trafiają do GitHuba.
- Oryginalny pełny backup zweryfikowany; wszystkie 42 sumy SHA-256 zgodne. Przygotowany plik migracyjny przeszedł walidację, nie zmieniono treści dokumentów.
- Właściciel potwierdził udane logowanie, import i działanie aplikacji oraz dodanie jej na ekran główny iPhone'a.
- Niezależny odczyt metadanych Google Drive potwierdził, że folder danych istnieje, zawiera dwie wersje JSON, a folder i pliki nie są udostępnione. Treści wersji nie udało się odczytać przez konektor, więc nie potwierdzono ponownie ich zgodności rekord po rekordzie. 
- Test logiki danych w Node: PASS. Właściciel powinien sprawdzić synchronizację iPhone–Mac po zwykłym zapisie i zachować oryginalne kopie poza aplikacją.
- Google Calendar: dodano adapter bez zależności od Claude, ograniczenie do kalendarzy studia i odczyt udostępnionego kalendarza Inspiracji. Wszystkie 33 aktywne powiązania w kopii pasują do rozpoznanych kalendarzy. Nie zmieniono danych ani wydarzeń. Testy Node: PASS. Aktywacja API, zakresy OAuth i test działania potwierdzone przez właściciela (patrz poniżej). Stara aplikacja pozostaje nietknięta.

- Właściciel potwierdził uruchomienie Google Calendar API, konfigurację zakresów OAuth, wyświetlanie wydarzeń oraz działanie integracji po teście dodania, zmiany i usunięcia sesji (potwierdzenie użytkownika, nie niezależny odczyt logów). Migracja funkcjonalna Rozliczeń zakończona na podstawie testu użytkownika. Zalecane pozostawienie niezależnych kopii i okresowe eksporty. Nie usuwano starej bazy ani aplikacji.

## Koniec sesji — 2026-12-24
- Stan: migracja funkcjonalna zakończona według użytkownika; brak otwartych zadań blokujących bieżące używanie Rozliczeń. Kod opublikowany pod https://svvveri.github.io/rozliczenia/.
- Następna sesja: przy pracy nad Rozliczeniami przeczytaj STATUS.md i README.md; nie powtarzaj importu ani konfiguracji, jeśli działają. Zachowaj format danych, istniejące powiązania, historię wersji, prywatność i zgodność iPhone/Mac. Nie twórz testowych wpisów w produkcji bez zgody.
- Zalecenia eksploatacyjne: okresowy niezależny backup; zachować oryginalny eksport Claude, zweryfikować kontrolnie zgodność kwot i synchronizację na obu urządzeniach oraz ewentualne pozostałe funkcje (np. NIP). Nie wyłączać źródeł przed potwierdzeniem kompletności danych. Projekt CRM studia przejmie w przyszłości rozliczenia całego studia; Rozliczenia pozostają osobistą aplikacją Veri.
- Szersza migracja Claude: dalej osobno ocenić pozostałe aplikacje i artefakty na podstawie przygotowanego raportu i archiwum; nie deklarować ukończenia całej migracji na podstawie samego uruchomienia Rozliczeń.

## Problem trwałości połączenia — aktualizacja 2026-12-24
- Użytkownik potwierdził wygasanie sesji OAuth na iPhonie i podpięcie konta rozliczeniowego Google Cloud. Kod rozwiązania (Cloud Run, szyfrowany dziennik offline, kontrolowane konflikty) przygotowano na gałęzi `trwale-polaczenie`, commit `9302f67`; szczegóły i kolejny krok w `BACKEND.md` na tej gałęzi. Produkcyjny frontend i baza pozostają bez zmian. Do wykonania wdrożenie backendu, konfiguracja OAuth, testy na żywo i dopiero aktywacja frontendu. Nie wykonywać importu ani nie deklarować ukończenia przed testami.

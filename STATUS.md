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


## Trwałe połączenie — 2026-12-24 (gałąź robocza)
- Przyczyna: Google GIS używa krótkotrwałego tokena w pamięci, bez refresh tokena; iPhone po wygaśnięciu sesji blokuje UI. Użytkownik potwierdził podpięcie konta rozliczeniowego Google Cloud do projektu Rozliczenia.
- Przygotowano backend Cloud Run z OAuth Authorization Code + PKCE, refresh tokenem szyfrowanym po stronie serwera, osobnym Secret Manager i Firestore na autoryzację urządzeń. Bez tokenów Google w nowym frontendzie. Dopuszczone tylko konto właściciela, podpisy urządzeń i ochrona przed replay. Adres aplikacji bez zmian.
- Przygotowano lokalny szyfrowany dziennik operacji, zapis przed uploadem, identyfikator pliku Drive przydzielany przed uploadem, odczyt i sprawdzenie wersji po zapisie, rebase różnych dokumentów i blokadę/eksport przy konflikcie tego samego dokumentu. Bez usuwania/importowania/nadpisywania starej bazy. Kolejka kalendarza; operacje o niepewnym wyniku wymagają sprawdzenia, nie są ślepo ponawiane.
- Stan: kod na gałęzi roboczej, backend-config wskazuje istniejącą usługę Cloud Run, main i produkcyjna baza nietknięte. PASS: składnia, test-core, test-calendar, test-offline (logika i sygnatura urządzenia). Nie wykonano integracji Firestore/Google API na żywo ani testów fizycznego iPhone/Mac. Nie twierdzić, że problem jest już rozwiązany produkcyjnie.
- Następne: sprawdzić callback istniejącego klienta OAuth i status Audience, a w przypadku Testing uzgodnić przejście na Production dla długotrwałego refresh tokena (jedno konto nadal w allowliście backendu), potwierdzić dostęp do starego folderu bez importu. Potem aktywować frontend, sprawdzić restart oraz offline i konflikt przed akceptacją. Brak pliku AGENTS.md na main w chwili odczytu.

- Klaudia potwierdziła w konsoli działającą usługę `rozliczenia-auth` w `europe-central2` (ostatnia aktualizacja 24.12, 14:41 CET). Z Maca GET `https://rozliczenia-auth-633020025193.europe-central2.run.app/health` zwrócił HTTP 200 i `{"ok":true}`. Potwierdza to dostępność serwera. OAuth, odświeżanie tokena i trwały zapis pozostają do sprawdzenia.

## Próba lokalna poza docs
Na osobnej gałęzi proba-odczytu przygotowano probe/README.md. Chromium z symulowanym backendem potwierdził parowanie, odczyt po przeładowaniu i blokadę uploadu. Brak wyniku rzeczywistego OAuth i odświeżania.

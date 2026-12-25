# Trwała sesja Rozliczeń — instrukcja wdrożenia (wersja robocza)

**Nie uruchamiać importu. Nie zmieniać głównej gałęzi przed sprawdzeniem backendu.** Dane klientów pozostają w istniejącym prywatnym folderze Drive; Cloud Run jedynie przekazuje żądania, Firestore przechowuje stan autoryzacji i zaszyfrowany grant, nie kopię rozliczeń. Publiczna aplikacja zachowuje adres i wygląd.

## 1. Serwer

Usługa już działa (potwierdzenie /health w STATUS.md). Poniższe instrukcje wdrożenia są archiwalne. Nie uruchamiaj ponownie skryptu.
Projekt `rozliczenia-518620`, Cloud Run w Warszawie, 0 minimalnych / 1 maksymalna instancja, rozliczanie za żądania. Firestore Native (domyślna baza, jeśli nie istnieje), Secret Manager, Cloud Build i Artifact Registry. Zakładany koszt przy małej aktywności mieści się w limitach darmowych, ale **nie jest gwarantowane 0 zł** (także egress, storage, build, logi, nadużycie publicznego endpointu). Ustaw alert budżetu; nie traktuj jako sztywnego limitu.

Cloud Shell (na koncie właściciela):
```bash
git clone --branch trwale-polaczenie https://github.com/svvveri/rozliczenia.git rozliczenia-session
cd rozliczenia-session
bash backend/deploy.sh
```
Skrypt wymaga wpisania TAK, tworzy dedykowane konta usługi i zasoby tylko w projekcie. Nie dodaje żadnego sekretu do repozytorium. Wpisz sekret **istniejącego** klienta OAuth typu Web, adres właściciela i własny prywatny kod parowania minimum 20 znaków. Sekret i kod w terminalu są ukryte. Jeżeli konsola Google nie pokazuje dawnego sekretu, dodaj nowy sekret do tego samego klienta bez usuwania starego. Nie wklejaj tych wartości w rozmowę. Nie obracaj klucza szyfrującego bez migracji zaszyfrowanej autoryzacji.

## 2. Google OAuth
- Użyj tego samego projektu i klienta, by zachować dostęp `drive.file` do istniejących plików. W klient OAuth dodaj autoryzowany redirect URI wypisany przez skrypt: `https://...run.app/oauth/callback`. Zachowaj istniejący JS origin.
- W Data Access zachowaj 4 zakresy Drive/Calendar; dodaj OIDC openid i email, jeżeli konsola wymaga deklaracji. Tryb zewnętrzny Testing wystawia refresh token tylko na 7 dni; dla trwałego działania zmień Audience na Production po przeglądzie komunikatu Google. Może być ekran niezweryfikowanej aplikacji; nie zgłaszaj publicznej dystrybucji. Backend niezależnie weryfikuje verified email właściciela i sub, wymaga prywatnego kodu parowania.
- Cloud Run endpoint publiczny technicznie, ale operacje danych wymagają zarejestrowanego podpisu ECDSA urządzenia i jednorazowego nonce; CORS ograniczony do originu GitHub Pages. Klucz prywatny urządzenia generowany lokalnie w WebCrypto, nieeksportowalny. Nie ma Google tokenów ani client secret w nowym frontendzie. Kod parowania wprowadzany tylko w czasie konfiguracji; nie jest utrwalany. Można cofnąć urządzenie w Firestore przez ustawienie `revoked:true` w jego dokumencie.
- Publiczne adresy różnych projektów tego samego właściciela GitHub Pages mają wspólny origin. Traktuj wszystkie publikowane tam skrypty jako zaufane; nie publikuj nieufnego kodu. Lokalna kopia szyfrowana kluczem przeglądarki jest dostępna na odblokowanym urządzeniu, nie chroni przed złośliwym skryptem tego samego originu ani wyczyszczeniem danych Safari.

## 3. Aktywacja i weryfikacja (jeszcze niewykonana)
1. Adres jest już w `docs/backend-config.js` na gałęzi roboczej. Sprawdź callback i status OAuth. Publikacja na main wymaga osobnej zgody po testach. Pusta konfiguracja uruchamia stary adapter.
2. Pierwsze otwarcie na iPhonie/Macu: wpisz prywatny kod konfiguracji, otwórz Google, zaakceptuj zakresy, skopiuj jednorazowy kod z callbacku, wróć na właściwe urządzenie i potwierdź. Klucz urządzenia zachowuje się po zamknięciu i restarcie, o ile system nie usunie danych witryny. Refresh Google działa po stronie serwera; cofnięcie zgody, polityka Google lub wyczyszczenie danych mogą wymagać ponownego parowania. Nie obiecujemy sesji wiecznej.
3. Potwierdź istniejącą liczbę klientów, rekordy, kalendarze bez importu. Nie tworzyć wpisów testowych bez zgody. Sprawdź zamknięcie/ponowne otwarcie, upływ ważności tokena, pracę bez internetu po pobraniu zasobów PWA i odtworzenie po powrocie sieci.
4. Zapis offline jest potwierdzony lokalnie dopiero po transakcji IndexedDB; wersję na Drive potwierdza osobny status. Proces przed pierwszym zakończonym zapisem lokalnym może zostać przerwany przez iOS. Wersje Drive append-only; jednoznaczne różne dokumenty mogą zostać scalone, ten sam zmieniony dokument lub rozgałęziona historia → zatrzymanie i eksport odzyskiwania. Nie kasuj historii ani kopii lokalnej.
5. Kolejka Calendar uruchamia się po potwierdzonym Drive. Operacja, której wynik jest niepewny (np. po przerwanym żądaniu), wymaga sprawdzenia i ręcznego uzgodnienia z kopią odzyskiwania; nie ma ślepego ponawiania. Kolejka zachowana, alert na dolnym pasku. Stare wydarzenia nie są odtwarzane przy starcie.
6. Rollback: **przed** wyłączeniem nowego trybu wyeksportuj kopię odzyskiwania i upewnij się, że kolejka jest pusta. Nie usuwaj IndexedDB ani historii Drive. Zmienna backend-config pusta przywraca stary adapter; nie używać równocześnie starego i nowego trybu.

## Testy
`node test-core.cjs`, `node test-calendar.cjs`, `node test-offline.cjs`; składnia JS i skryptu shell. Testy lokalne nie zastępują integracji Firestore, OAuth i fizycznego Safari. Weryfikacja produkcyjna wstrzymana do uzgodnienia testu OAuth.

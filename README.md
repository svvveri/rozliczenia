# Rozliczenia — niezależna wersja webowa (Google Drive)

**STATUS: aktualny stan wdrożenia i weryfikacji jest w [STATUS.md](STATUS.md).** Uproszczone parowanie zostało opublikowane i właściciel potwierdził działanie na Macu i iPhonie. Odnowienie tokena po upływie ważności pozostaje do sprawdzenia. Nie wykonano zapisów danych produkcyjnych.

## Co się zmienia
- Jedyny profil to Veri. Dane nie wychodzą do żadnego modelu AI.
- Logowanie Google; zakres uprawnień Drive: `drive.file` — pliki utworzone/otwarte przez tę aplikację.
- Widoczny folder `!Rozliczenia` w Twoim prywatnym My Drive. Każdy potwierdzony zapis tworzy nowy kompletny plik JSON (klienci, wytwórnie, kosz, zgłoszenia i ustawienia), a nie nadpisuje starszego. Wersje są także historią kopii. Niezależny eksport na Maca nadal zalecany. Nie usuwaj ręcznie plików historii, bo aplikacja nie zaakceptuje przerwanej historii.
- Jednoczesny zapis może stworzyć dwie wersje; obie pozostają na Dysku. Po wykryciu konfliktu aplikacja wstrzymuje zapis, oferuje eksport sesji i wymaga ręcznego uzgodnienia wersji. Nie deklarujemy transakcyjności Google Drive. W praktyce edytuj na jednym urządzeniu na raz i czekaj na potwierdzenie.
- Do synchronizacji potrzebny internet; zmiany są zachowywane lokalnie i trafiają do kolejki. W trwałym połączeniu refresh token jest przechowywany zaszyfrowany po stronie backendu. Cofnięcie zgody Google, wyczyszczenie danych witryny albo polityka Google może wymagać ponownego parowania.
- Integracja Google Calendar jest uruchomiona i działa według testów właściciela. Identyfikatory i relacje istniejących wydarzeń są zachowane. NIP pozostaje funkcją dotychczasowego frontendu, jeszcze niezweryfikowaną bezpośrednio w przeglądarce.

## Konfiguracja — instrukcja odtworzenia (już wykonana w produkcji)
**Nie importuj ponownie bazy działającej aplikacji.**
Poniższe kroki są zachowaną historią pierwotnej migracji, nie instrukcją dla obecnej aplikacji. Nie twórz ponownie projektu ani OAuth, nie importuj danych. Dla wdrożenia aktualizacji użyj sekcji „Wdrożenie i weryfikacja” w `BACKEND.md`.
1. W osobnym repozytorium `svvveri/rozliczenia` umieszczaj wyłącznie kod. Repozytorium jest publiczne ze względu na GitHub Pages Free. **Nigdy nie commituj backupu, importu, tokenów ani danych klientów.**
2. W Settings → Pages wybierz Deploy from a branch, branch `main`, katalog `/docs`, Save. Wymuś HTTPS. Adres aplikacji: `https://svvveri.github.io/rozliczenia/` (po udanym wdrożeniu). Używaj osobnego projektu OAuth, nie klienta Notatnika.
3. Na https://console.cloud.google.com utwórz nowy projekt Rozliczenia, włącz Google Drive API.
4. Skonfiguruj ekran zgody OAuth zewnętrzny / testowanie; jako jedynego użytkownika testowego dodaj własny adres Google. Zakres `https://www.googleapis.com/auth/drive.file`.
5. Utwórz klienta OAuth typu aplikacja internetowa. Dodaj dokładny origin `https://svvveri.github.io` (bez ścieżki /rozliczenia/) w autoryzowanych źródłach JavaScript. W `docs/config.js` wstaw publiczny Client ID (nie sekret) i wdroż. Nie zmieniaj trybu OAuth na publiczny bez przeglądu.
6. Przygotuj plik migracyjny z **oryginalnego ZIP** (poza repo, na Macu):
   ```bash
   python3 prepare-import.py ~/Downloads/rozliczenia-backup-2026-12-23.zip ~/Downloads/import-rozliczenia.json
   ```
   Skrypt nie nadpisuje pliku i sprawdza każdą sumę SHA-256, liczebność oraz powiązania. Zapisuje dane tylko do nowo utworzonego pliku.
7. W nowej aplikacji połącz z Google, wybierz plik importu JSON. Import nie nadpisze istniejącej bazy. Przed importem danych produkcyjnych sprawdź logowanie i interfejs na odrębnym projekcie testowym z fikcyjnymi danymi.
8. W Safari na iPhonie wybierz Udostępnij → Dodaj do ekranu początkowego. Na Macu otwórz ten sam link.
9. Przed przejściem produkcyjnym wykonaj świeży eksport z Claude, bez równoczesnej edycji. Importuj do pustej konfiguracji produkcyjnej, porównaj liczebności i kwoty, sprawdź realny zapis na iPhonie i odczyt na Macu. Nie wyłączaj starej aplikacji przed ukończeniem tego kroku.

## Historyczna walidacja migracji
- Oryginalny backup: wszystkie 42 sumy; 40 dokumentów; 14 klientów / 154 pozycje, 2 wytwórnie, 21 kosza, 1 zgłoszenie, 2 ustawienia. Format importu przeszedł walidację, treści JSON zachowane.
- Składnia plików JS poprawna; testy logiki wersjonowania, edycji, usuwania, konfliktu i odrzucenia obcego profilu przeszły w Node.
- Właściciel potwierdził publikację, logowanie i import. Stara baza pozostała nietknięta.

## Google Calendar
- W projekcie OAuth Rozliczenia włącz Google Calendar API. W Google Auth Platform → Data Access dodaj:
  - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
  - `https://www.googleapis.com/auth/calendar.events.owned`
  - `https://www.googleapis.com/auth/calendar.events.readonly`
- Zakresy Drive i Calendar oraz tryb Production są już skonfigurowane według informacji właściciela. Nie zmieniaj ich przy tej aktualizacji.
- Rozpoznawanie kalendarzy po nazwie i roli; trzy kalendarze studia z prawem właściciela, kalendarz Inspiracji udostępniony do odczytu. Brak identyfikatorów prywatnych w kodzie.
- Import i start nigdy nie odtwarzają starych wydarzeń. Nowe operacje kalendarza dopiero po potwierdzeniu odpowiedniego zapisu na Dysku. Zmiany powiązanych wydarzeń weryfikują pochodzenie. Kalendarz nie jest transakcyjny z Dyskiem; w razie błędu sprawdź oba przed ponowieniem. 
- Testy `node test-core.cjs` i `node test-calendar.cjs` (symulowane API) PASS. Właściciel potwierdził działanie po skonfigurowaniu API, uprawnień, odczytu i kontrolowanego testu zapisu. Nie odczytano niezależnie logów produkcyjnych.

## Trwałe połączenie — uproszczone parowanie
Aktualny frontend v2 korzysta z istniejącego backendu Cloud Run i zachowuje lokalną kopię, kolejkę Drive i Calendar oraz backup JSON. Właściciel zgłosił, że na Macu ekran wpisania kodu kończył się dwukrotnie błędem `Invalid or expired pairing`. W nowej wersji konfiguracja ma jeden prywatny kod, jeden przycisk „Połącz z Google” i automatyczne dokończenie na tym samym kluczu urządzenia po zgodzie Google. Kod z callbacku pozostaje jedynie w zwiniętym bloku zgodności dla starych, już otwartych wersji aplikacji.

Nowa ścieżka używa podpisanego `POST /pair/status` z losowym nonce. Backend sprawdza stan, klucz, ważność i OAuth właściciela. Krótki, grant-free receipt pozwala bezpiecznie ponowić status po utracie HTTP odpowiedzi bez ponownego zapisu grantu. Użytkownik może też przerwać oczekiwanie i zacząć ponownie bez czekania na wygaśnięcie. Testy transakcji i UI Chromium sprawdzają te ścieżki z symulowanym API. Testy automatyczne nie obejmują OAuth na żywo ani fizycznego Safari/PWA; późniejsze potwierdzenie użytkownika opisano w STATUS.md. Szczegóły w `BACKEND.md`.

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
- Użyj tego samego projektu i klienta, by zachować dostęp `drive.file` do istniejących plików. Zachowaj jeden kanoniczny, zarejestrowany adres `https://rozliczenia-auth-633020025193.europe-central2.run.app/oauth/callback` i istniejący JS origin. `BASE_URL` backendu musi być dokładnie `https://rozliczenia-auth-633020025193.europe-central2.run.app`; nie zastępuj go aliasem `https://rozliczenia-auth-yq23hnaymq-lm.a.run.app` zwracanym przez `gcloud run services describe`. Alias działa dla HTTP, lecz powoduje `redirect_uri_mismatch` przy OAuth. Archiwalny `deploy.sh` właśnie z tego powodu nie powinien być ponownie uruchamiany. Aktualny stan w `STATUS.md`.
- W Data Access zachowaj zakresy Drive/Calendar i OIDC openid/email. Klient jest w trybie Production; wartość callbacku w Google Console i `BASE_URL` w aktywnej rewizji zweryfikowano 26.12, `/health` odpowiada 200; pełen test zgody Google pozostaje do wykonania. Backend niezależnie weryfikuje verified email właściciela i `sub`, a przy starcie wymaga prywatnego kodu konfiguracji.
- Cloud Run endpoint publiczny technicznie, ale operacje danych wymagają zarejestrowanego podpisu ECDSA urządzenia i jednorazowego nonce; CORS ograniczony do originu GitHub Pages. Klucz prywatny urządzenia generowany lokalnie w WebCrypto, nieeksportowalny. Nie ma Google tokenów ani client secret w nowym frontendzie. Prywatny kod konfiguracji jest używany tylko przy rozpoczęciu; nie jest utrwalany. Można cofnąć urządzenie w Firestore przez ustawienie `revoked:true` w jego dokumencie.
- Publiczne adresy różnych projektów tego samego właściciela GitHub Pages mają wspólny origin. Traktuj wszystkie publikowane tam skrypty jako zaufane; nie publikuj nieufnego kodu. Lokalna kopia szyfrowana kluczem przeglądarki jest dostępna na odblokowanym urządzeniu, nie chroni przed złośliwym skryptem tego samego originu ani wyczyszczeniem danych Safari.

## 3. Parowanie bez drugiego kodu
1. Użytkownik podaje prywatny kod konfiguracji i wybiera jedyny główny przycisk „Połącz z Google”. Strona tworzy lokalny, nieeksportowalny klucz ECDSA, a `/pair/start` sprawdza jego podpis i kod konfiguracji. Backend zapisuje losowy `state`, klucz publiczny i 10-minutowe wygaśnięcie. PKCE S256 wiąże callback Google z tą próbą.
2. Właściciel sam wybiera konto Google i udziela zgody w Google. Backend wymaga `email_verified === true`, zgodności emaila z `OWNER_EMAIL`, `sub`, refresh tokena i wymaganych zakresów. Zgoda nie jest klikana automatycznie.
3. Callback zapisuje zaszyfrowany grant w tymczasowej próbie. Po powrocie urządzenie wysyła `POST /pair/status` z zapisanym `state`, świeżym nonce i podpisem lokalnego klucza. Transakcja Firestore sprawdza tę samą próbę, termin, podpis, powtórzenie nonce oraz niezmienny `sub`; w jednej transakcji zapisuje grant i rejestrację urządzenia oraz krótkie potwierdzenie.
4. Drugi kod nie jest potrzebny do zachowania tych samych dowodów: jego funkcję powiązania pełnią losowy stan OAuth oraz podpis urządzenia, który już rozpoczął próbę. Sam `state` nie wystarcza do finalizacji, bo endpoint wymaga świeżego podpisu kluczem odpowiadającym kluczowi zapisanemu w próbie. Odpowiedź jest jednokrotna i atomowa. Zwinięta informacja o kodzie pozostaje wyłącznie zgodnością dla starszej strony już otwartej przy wdrożeniu.
5. Receipt jest powiązany z hashem `state` i kluczem urządzenia, wygasa po 10 minutach i nie zawiera grantu ani kodu. Jeśli transakcja zatwierdzi się, ale HTTP odpowiedź zaginie, retry z tym samym state, świeżym podpisem i nonce odczytuje receipt. Backend weryfikuje też, że urządzenie nadal istnieje i nie zostało cofnięte. Retry nie zapisuje ponownie grantu ani urządzenia.
6. Jeśli Safari zawiesi aplikację, po powrocie polling kontynuuje; po przeładowaniu stan próby z IndexedDB jest sprawdzany automatycznie. Polling kończy się po 10 minutach od rozpoczęcia. Jeśli okno Google zniknie, użytkownik może przerwać oczekiwanie i zacząć nową próbę od razu. Odmowa Google kończy próbę. Do danych Google aplikacja przechodzi dopiero po atomowym sparowaniu.

## 4. Wdrożenie i weryfikacja
1. Gałąź zmiany jest oparta o aktualny `origin/main`. Najpierw wdrożyć backend z nowym endpointem `/pair/status`; `/pair/start` i `/pair/finish` zachowują zgodność wsteczną. Stary frontend nadal może użyć istniejącego kodu fallback w callbacku. Nie zmieniać sekretów, bazy, projektu ani infrastruktury.
2. Następnie opublikować frontend na istniejącym GitHub Pages. Nie wymaga zmiany URL aplikacji. Backend jest wdrożony przed użyciem przez nowy frontend, więc nie powstaje okres, w którym nowy klient nie ma obsługi serwerowej. Zachować stare endpointy przez co najmniej okres aktualizacji istniejących kart/PWA.
3. Na urządzeniach użytkowników otworzyć aplikację, wpisać prywatny kod konfiguracji, wybrać konto właściciela, zaakceptować zakresy i wrócić z Safari do Rozliczeń. Nowa ścieżka nie prosi o kopiowanie ani wpisywanie drugiego kodu. Nie importować danych. Najpierw potwierdzić odczyt i lokalny backup; zachować istniejącą bazę oraz grant.
4. Przed przejściem do produkcji sprawdzić zamknięcie/ponowne otwarcie, upływ ważności tokena, pracę bez internetu po pobraniu zasobów PWA i odtworzenie po powrocie sieci. Weryfikacja z rzeczywistym OAuth, Firestore, Safari oraz fizycznym iPhone/Mac pozostaje do wykonania. Nie tworzyć wpisów testowych bez zgody.
## 5. Dane, kolejki i rollback
- Potwierdź istniejącą liczbę klientów, rekordy i kalendarze bez importu. Zapis offline jest potwierdzony po transakcji IndexedDB; wersję Drive potwierdza osobny status. Wersje Drive są append-only. Konflikt tego samego dokumentu lub rozgałęziona historia zatrzymują synchronizację i wymagają eksportu odzyskiwania.
- Kolejka Calendar rusza po potwierdzonym Drive. Wynik niepewnej operacji wymaga sprawdzenia i uzgodnienia z kopią odzyskiwania, bez ślepego ponawiania. Stare wydarzenia nie są odtwarzane przy starcie.
- Rollback: przed wyłączeniem trybu wyeksportuj kopię odzyskiwania i upewnij się, że kolejka jest pusta. Nie usuwaj IndexedDB ani historii Drive. Nie uruchamiaj dwóch trybów równocześnie.

## Testy
`node test-core.cjs`, `node test-calendar.cjs`, `node test-offline.cjs`, `node test-pairing-core.cjs`, `node test-pairing-ui.cjs`; składnia JS. Test rdzenia transakcyjnego sprawdza utratę odpowiedzi po zatwierdzeniu, retry tego samego state, brak ponownego zapisu grantu, związanie state i cofnięte urządzenie. Test UI używa Chromium i symulowanego API; sprawdza ścieżkę sukcesu, urządzenie nieparowane, odmowę dla obcego urządzenia, wygaśnięcie, wznowienie, utratę odpowiedzi i wcześniejszy restart. Testy nie zastępują integracji Firestore, rzeczywistej zgody OAuth i fizycznego Safari/PWA na iPhonie/Macu.

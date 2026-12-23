# Dart Tracker

Licznik do darta (X01) na iPada: mecze, turnieje, liga i statystyki. Działa offline, a dane graczy zostają na urządzeniu.

## Funkcje

- **Mecz:** 301/501/701 lub własna liczba punktów, double/single/master out, opcjonalnie double in. Od 1 do 8 graczy.
- **Format:** best of N albo pierwszy do N legów.
- **Wpisywanie:** suma z trzech lotek, podpowiedzi zakończeń, cofanie bez limitu. Przy przekroczeniu wpisuje się 0.
- **Turnieje:** puchar, drabinka przegranych, grupy + puchar i liga z play-offem. Osobny format dla każdej rundy, losowanie par, własne szablony.
- **Statystyki:** średnia z 3 i pierwszych 9 lotek, skuteczność na doublach, zakończenia, najlepszy leg, 60+/100+/140+/180, bilans z rywalami i wykres średniej w czasie.

## Instalacja na iPadzie

1. Otwórz w Safari adres strony z GitHub Pages.
2. Wybierz **Udostępnij → Do ekranu początkowego**.
3. Uruchom aplikację z ikony, za pierwszym razem z włączonym internetem.

## Dane i kopia zapasowa

Gracze i wyniki są zapisane tylko na urządzeniu. Usunięcie aplikacji kasuje historię, dlatego co jakiś czas zapisz kopię: **Gracze → Zapisz kopię**. Przywracanie: **Gracze → Wczytaj kopię** (zastępuje obecne dane).

## Dla programistów

Czysty JavaScript, bez zależności i bez budowania. Testy wymagają Node 22+, a serwer lokalny Pythona 3.

```bash
npm start   # http://localhost:8080
npm test
```

| Plik | Rola |
|---|---|
| `js/engine.js` | zasady X01 i podpowiedzi zakończeń |
| `js/stats.js` | statystyki |
| `js/tournament.js` | drabinki, grupy, tabele |
| `js/db.js` | zapis w IndexedDB, kopia zapasowa |
| `js/app.js` | ekrany |
| `sw.js` | działanie offline |

Po zmianie plików aplikacji `npm test` poda nową wartość `VERSION` do wklejenia w `sw.js`. Bez tego iPad nie pobierze aktualizacji.

Publikacja: **Settings → Pages → Deploy from a branch → `main` / `(root)`**.

## Licencja

Kod: [MIT](LICENSE). Czcionki Anton i Barlow: [SIL OFL](fonts/OFL.txt).

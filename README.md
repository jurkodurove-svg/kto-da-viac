# Kto dá viac?

Silvestrovská hra na telku a mobily. Na telke sa ukáže známa tvár, každý jej na mobile dá 0 až 10 a **kto dal najviac, pije**.

## Ako sa hrá

1. Na počítači pripojenom k telke otvor hlavnú stránku a klikni na ňu, tým sa zapne zvuk. Tlačidlo vľavo zapne celú obrazovku.
2. Hostia naskenujú QR kód, napíšu meno a vyberú si bojovníka.
3. Prvý prihlásený má joystick: spúšťa kolá, mení nastavenia a môže joystick odovzdať. Pomôže aj medzerník na počítači.
4. Raz za 20 kôl môže každý dať **superlike 11**. Kto ho dá, ten skoro určite pije.
5. Každé 8. kolo je **hádacie**: jeden hráč hodnotí naostro a ostatní hádajú, koľko dal. Hodnotiaci sa strieda: každý príde na rad raz, kým sa nevystriedajú všetci. Pije, kto je od jeho čísla najďalej. Ak všetci trafia, pije on. Treba aspoň 3 hráčov.
6. Tvár, o ktorej nechcete hlasovať, preskočí ten s joystickom (tlačidlo na mobile) alebo kláves `X` na telke.
7. Na konci hry sa na telke striedajú výsledky a karty **Kto má aký typ**: ženy alebo muži, naši alebo svetoví, herečky, speváčky či športovkyne, koho mal kto najradšej a koho najmenej, či ide po mladých alebo zrelých, a štítky ako Fandí Čechom, Ide po hviezdach, Všetko alebo nič, Svojský vkus, superlike a najväčší úlet oproti ostatným. Každý vidí svoj typ aj na mobile.

Každá osoba má až 4 fotky z rôznych rokov, na telke sa striedajú každé 4 sekundy. Telka si pamätá, koho už ukázala, a neopakuje ho, kým sa neminú všetci.

Na telke: `medzerník` ďalej, `X` preskočiť tvár, `S` nastavenia, `Esc` zavrie nastavenia. V úvode sa hráč vyhodí dvojitým ťuknutím na jeho meno. Nechaj stránku na telke otvorenú a viditeľnú.

## Pred párty

- Vyskúšaj hru na wifi, na ktorej sa bude hrať. Telka aj mobily potrebujú internet.
- Polnočné odpočítavanie si pozrieš cez `index.html?tv&nova&polnoc=70`.

## Ako to funguje

Čistá statická stránka bez servera, bez účtov a bez kľúčov. Mobily a telka si posielajú zašifrované správy cez tri verejné MQTT servery naraz, takže výpadok jedného nevadí. Mená hráčov a hlasy zostávajú v prehliadači telky.

| Priečinok | Čo v ňom je |
|---|---|
| `js/game.js` | pravidlá hry |
| `js/net.js` | spojenie telky a mobilov |
| `js/tv.js`, `js/play.js` | obrazovka telky a mobilu |
| `data/`, `photos/` | databáza osobností a ich fotky |
| `test/` | skúšky |

Spustenie u seba: `python3 -m http.server 4599` a otvor `http://localhost:4599`.

Skúšky: `node --test test/game.test.mjs` a `node test/net.test.mjs`.

## Licencie

Fotky sú z Wikimedia Commons, autori a licencie sú na stránke `credits.html`. Písmo Jersey 10 má licenciu SIL OFL. Knižnica MQTT.js má licenciu MIT.

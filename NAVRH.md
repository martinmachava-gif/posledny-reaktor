# Posledný reaktor – návrh hry (verzia 2: levely)

Sci-fi tower defense pre jedného hráča. Hrá sa v prehliadači, hlavne na mobile (na výšku), aj na počítači.
Tento súbor je záväzné zadanie. Čísla sú východiskové a ladia sa botom (kapitola 11); pravidlá sa nemenia bez dohody.

**Zmena oproti verzii 1 (po prvom hraní):** skladanie mapy zo sektorov sa ukázalo ako nudné a hra bola príliš
ľahká a pasívna. Sektory, ponuka kariet a jedna 30-vlnová hra sa rušia. Nahrádza ich kampaň levelov s vlastnými
mapami, tlak od prvej vlny, vlny na odpočet a orbitálne zásahy. Veže, energie, reakcie a stroje ostávajú.

## 1. Hlavná myšlienka

Brániš reaktor kolónie pred vlnami zdivočených strojov v kampani **10 levelov**. Každý level má vlastnú mapu,
vlastnú sadu veží a prináša jednu novú vec. Tri piliere:

1. **Každý level je iná úloha.** Iná mapa, iné brány, iné veže k dispozícii, málo stavebných miest.
2. **Energie spolu reagujú.** Veže aj orbitálne zásahy dávajú strojom stavy; dva rôzne stavy spustia reakciu.
3. **Stále je čo robiť.** Vlny prichádzajú na odpočet, kreditov je málo a zásahmi z orbity hráč sám spúšťa reakcie.

Level trvá 6–8 minút. Reaktor má **10 bodov integrity**; pri 0 je prehra. Výhra = prežiť všetky vlny levelu.

## 2. Kampaň

- Level sa odomkne prejdením predošlého. Úvodná obrazovka je výber levelu: názov, hviezdičky, zámok.
- **Hviezdičky:** 3 ★ pri integrite aspoň 9, 2 ★ pri aspoň 5, 1 ★ za výhru.
- **Ťažký režim** je dostupný hneď, ako je level odomknutý (verzia 3) – hráč si obtiažnosť volí sám. Stroje majú
  viac života (násobok je po leveloch, +32 % až +116 %), rýchlosť +5 %, štartové kredity −10 %. Hviezdičky sa
  počítajú zvlášť a výhra v ktoromkoľvek režime odomkne ďalší level. Po výhre na 3 ★ v normálnom režime hra
  ťažký režim sama ponúkne. Dôvod: medzi bežnou a premyslenou hrou je rozdiel v sile zhruba ×1,6, takže jedno
  nastavenie nevyhovie obom – normálny režim je pokojnejší, ťažký je výzva pre toho, komu je normálny ľahký.
  Hviezdičky sa v ňom počítajú zvlášť.
- Pred levelom karta: mapa, dostupné veže a zásahy, čo je nové (krátky text, ktorý novinku naučí), režim, Hrať.
- Vlny levelu sú **vždy rovnaké** (generujú sa z pevného seedu levelu), aby sa dal level naučiť a zlepšovať.

| # | Názov | Veže k dispozícii | Zásahy | Nové stroje | Vĺn | Zvláštnosť |
|---|---|---|---|---|---|---|
| 1 | Prvý kontakt | guľomet, plameňomet | termo | dron, skaut | 8 | – |
| 2 | Mráz a oheň | + kryo žiarič | termo, kryo | tank | 10 | prvá reakcia (Tepelný šok) |
| 3 | Dve brány | + oblúková cievka | oba | roj | 10 | dve brány |
| 4 | Krátka cesta | + kyselinový mínomet | oba | štítový nosič | 10 | krátka trasa, málo miest |
| 5 | Rázcestie | + raketomet | oba | – | 12 | trasa sa delí; boss Rušička |
| 6 | Tunel | + zosilňovač (všetky) | oba | opravár | 10 | tunely |
| 7 | Špirála | všetky | oba | materská loď, tienené | 12 | veľmi dlhá trasa okolo reaktora |
| 8 | Tri brány | všetky | oba | – | 12 | tri brány, málo kreditov; boss Kolos |
| 9 | Križovatka | všetky | oba | – | 12 | trasa križuje samu seba, magnetické polia |
| 10 | Jadro roja | všetky | oba | – | 15 | druhá brána sa otvorí vo vlne 6; boss Jadro roja |

## 3. Mapy

Každá mapa je mriežka **9 × 13 buniek** (x 0–8 zľava, y 0–12 zhora), aby sa na mobile na výšku zmestila celá.

Znaky: `#` skala (nič), `.` stavebné miesto, `^` plošina (stavebné miesto, veža má +25 % dosah),
`$` ložisko (stavebné miesto, veža na ňom dáva +6 kreditov po každej vlne), `o` trasa,
`~` trasa s magnetickým poľom (stroje −25 % rýchlosť), `=` tunel, `S` brána, `R` reaktor.

- Stavať sa dá **len** na `.`, `^`, `$`. Jedna veža na miesto.
- **Trasy sú dané zoznamom bodov** `[x, y]` od brány po reaktor (úseky len vodorovné a zvislé). Ak sa mriežka a
  trasa nezhodujú, platí trasa – mriežku oprav a nahlás to. Test overí, že každá bunka trasy je v mriežke
  znakom trasy a naopak.
- **Viac trás z jednej brány** (level 5): stroje sa medzi ne striedajú. **Viac brán**: vlna sa delí medzi brány.
- **Tunel `=`**: stroj v tuneli sa nedá zamerať ani zasiahnuť plošným účinkom či zásahom; stavy mu dobiehajú.
  Kreslí sa ako tieň pod zemou, aby hráč videl, kde vyjde.
- **Križovanie** (level 9): trasa prejde tou istou bunkou dvakrát; „prvý/posledný“ sa ráta podľa zvyšnej cesty stroja.

### Level 1 – Prvý kontakt
```
#S#######
#o.######
#o##.#.##
#ooooooo#
##.#^#.o#
#.#.#.#o#
#ooooooo#
#o.#.#.##
#o#.#^#.#
#ooooooo#
##.#.#.o#
#######o#
#######R#
```
Trasa: `[1,0] [1,3] [7,3] [7,6] [1,6] [1,9] [7,9] [7,12]`

### Level 2 – Mráz a oheň
```
#######S#
####.#.o#
#ooooooo#
#o.#.####
#o#^#.#.#
#o#.oooo#
#o.#o.#o#
#o#.o#^o#
#o.#o.#o#
#o#.o##o#
#oooo.#o#
##.#.##o#
#######R#
```
Trasa: `[7,0] [7,2] [1,2] [1,10] [4,10] [4,5] [7,5] [7,12]`

### Level 3 – Dve brány
```
#S#####S#
#o.###.o#
#ooo#.#o#
#.#o^ooo#
###o.o.##
#ooo#o#.#
#o.#.ooo#
#o#.#.#o#
#oooo#.o#
#.#.o.#o#
####oooo#
###.o.###
####R####
```
Trasa A: `[1,0] [1,2] [3,2] [3,5] [1,5] [1,8] [4,8] [4,12]`
Trasa B: `[7,0] [7,3] [5,3] [5,6] [7,6] [7,10] [4,10] [4,12]`

### Level 4 – Krátka cesta
```
####S####
###.o####
####o####
###^o#^##
####oooo#
####.#.o#
#####^#o#
####.#.o#
####oooo#
###.o####
####o.###
###^o####
####R####
```
Trasa: `[4,0] [4,4] [7,4] [7,8] [4,8] [4,12]`

### Level 5 – Rázcestie
```
####S####
###.o.###
#ooooooo#
#o.###.o#
#o##^##o#
.o.#.#.o.
#o##.##o#
$o.#^#.o$
#o#####o#
#ooooooo#
###.o.###
####o####
####R####
```
Ľavá trasa: `[4,0] [4,2] [1,2] [1,9] [4,9] [4,12]`
Pravá trasa: `[4,0] [4,2] [7,2] [7,9] [4,9] [4,12]` (stroje sa striedajú)

### Level 6 – Tunel
```
####.#.##
Sooooooo#
#.#.#.#o#
######.o#
#.#####o#
#o=====o#
.o.####.#
#o#.#^#.#
#o.#.#.##
#oo===oo#
###.#.#o#
###.oooo#
####R####
```
Trasa: `[0,1] [7,1] [7,5] [1,5] [1,9] [7,9] [7,11] [4,11] [4,12]`

### Level 7 – Špirála
```
Soooooooo
###.#.##o
ooooooo#o
o.##^#o.o
o#ooo#o#o
o.o.o.o.o
o#o#R^o#o
o#o.#.o#o
o#o^##o#o
o.o##.o.o
o#ooooo#o
o##.#.##o
ooooooooo
```
Trasa: `[0,0] [8,0] [8,12] [0,12] [0,2] [6,2] [6,10] [2,10] [2,4] [4,4] [4,6]`

### Level 8 – Tri brány
```
####S####
###.o.###
Soo#o#ooS
#.o.o.o.#
##o#o#o##
#$o^o^o.#
##o#o#o##
#.ooooo.#
##.#o.###
#oooo#.##
#o.#.####
#oooo.###
####R####
```
Ľavá: `[0,2] [2,2] [2,7] [4,7] [4,9] [1,9] [1,11] [4,11] [4,12]`
Pravá: `[8,2] [6,2] [6,7] [4,7] [4,9] [1,9] [1,11] [4,11] [4,12]`
Horná: `[4,0] [4,9] [1,9] [1,11] [4,11] [4,12]`

### Level 9 – Križovatka
```
#########
##ooooooo
#.o^#.##o
Soooooo#o
#.o.#.o.o
##o###o#~
#.o.^.o.~
##o###o#~
#$o.#.o#o
##o~~~o#o
#####.#.o
###.ooooo
####R####
```
Trasa: `[0,3] [6,3] [6,9] [2,9] [2,1] [8,1] [8,11] [4,11] [4,12]` (v bunke `[2,3]` križuje samu seba)

### Level 10 – Jadro roja
```
####S####
###.o.###
#oooo.###
#o.#^#.##
#o#.#.###
#oo~~~ooS
#.#.#^#o#
##.#.#.o#
#oo===oo#
#o.#^#.##
#o#.#.###
#oooo.###
####R####
```
Hlavná: `[4,0] [4,2] [1,2] [1,5] [7,5] [7,8] [1,8] [1,11] [4,11] [4,12]`
Druhá brána (otvorí sa vo vlne 6, hra na to vlnu vopred upozorní): `[8,5] [7,5] [7,8] [1,8] [1,11] [4,11] [4,12]`

## 4. Veže

Dosah je v bunkách. Tri úrovne. Úroveň 2 stojí 75 % základnej ceny, úroveň 3 stojí 125 %.
Úroveň 2: poškodenie ×1,45, dosah +0,2, sila reakcie 1,5. Úroveň 3: poškodenie ×2,1, dosah +0,4, sila reakcie 2,2.
Predaj vráti 70 % všetkého, čo veža stála. Cieľ sa dá prepnúť: prvý / posledný / najsilnejší / najbližší.

| Veža | Energia | Cena | Dosah | Poškodenie | Interval | Zvláštnosť |
|---|---|---|---|---|---|---|
| Guľomet | kinetická | 50 | 2,6 | 8 | 0,35 s | jeden cieľ |
| Plameňomet | termo | 90 | 1,7 | 6 | 0,2 s | zasiahne všetkých v kuželi 60°, dáva stav „horí“ |
| Kryo žiarič | kryo | 80 | 2,2 | 3 | 0,5 s | dáva stav „mrzne“ |
| Oblúková cievka | elektro | 110 | 2,4 | 14 | 0,9 s | zasiahne spolu 3 ciele (každý skok −25 %), dáva stav „nabitý“ |
| Kyselinový mínomet | kyselina | 100 | 3,5 (min. 1,0) | 10 | 1,6 s | výbuch 0,8; kaluž 3 s dáva stav „leptá“ |
| Raketomet | výbušná | 140 | 4,5 (min. 1,2) | 60 | 2,5 s | výbuch 1,0; **prenesie stavy cieľa na všetkých zasiahnutých** |
| Zosilňovač | – | 90 | 1,5 | – | – | veže v dosahu strieľajú rýchlejšie o 20/30/40 % podľa úrovne (nesčíta sa) |

Zosilňovač bol vo verzii 1 zbytočný – dolaď ho tak, aby sa v leveloch 6–10 oplatil (smieš meniť cenu, dosah, silu).

## 5. Orbitálne zásahy

Hráč má až dva zásahy. Ťukne na tlačidlo zásahu, potom na miesto na mape; ukáže sa kruh účinku a zásah
dopadne po 0,6 s. Dá sa zrušiť. Tlačidlo ukazuje nabíjanie.

| Zásah | Polomer | Účinok | Nabíjanie |
|---|---|---|---|
| Termo úder | 1,3 | poškodenie + stav „horí“ | 22 s |
| Kryo impulz | 1,6 | stav „mrzne“ a 1,5 s úplné zastavenie (bossovia sa len spomalia) | 28 s |

- Zásahy spúšťajú reakcie rovnako ako veže. Poškodenie a sila reakcie zásahu sú dané levelom (v dátach levelu),
  aby zásahy ostali užitočné aj v neskorých leveloch a neboli silnejšie než dobrá obrana.
- Na začiatku levelu sú nabité do polovice. Nabíjajú sa len počas hry (nie v pauze).

## 6. Stavy a reakcie

| Stav | Od | Trvanie | Účinok |
|---|---|---|---|
| horí (termo) | Plameňomet, Termo úder | 3 s | 4 poškodenie/s × sila reakcie |
| mrzne (kryo) | Kryo žiarič, Kryo impulz | 2 s | pohyb −35 % |
| nabitý (elektro) | Oblúková cievka | 2,5 s | sám nič |
| leptá (kyselina) | Kyselinový mínomet | 3 s | 5 poškodenie/s × sila reakcie |

Pravidlá:
- Nové nanesenie rovnakého stavu ho obnoví (nesčíta sa).
- **Reakcia** nastane, keď stroj dostane stav a už má iný stav. Oba stavy sa spotrebujú. Ak má stroj viac
  iných stavov, reaguje ten najstarší.
- Stroj má po reakcii 1 s, počas ktorej sa na ňom ďalšia reakcia nespustí (stavy sa len ukladajú).
- Sila reakcie sa berie z veže alebo zásahu, ktorý naniesol spúšťajúci stav.
- Pri reakcii vyskočí jej názov a efekt. Pri prvom objavení sa ukáže oznam „Objavená reakcia: …“.

| Stavy | Reakcia | Účinok (× sila reakcie pri poškodení) |
|---|---|---|
| termo + kryo | **Tepelný šok** | pancier 0 na 5 s, 30 poškodenie |
| termo + kyselina | **Výbuch** | 40 poškodenie všetkým do 1,2 bunky |
| termo + elektro | **Plazma** | zničí štít a 6 s sa neobnovuje, 25 poškodenie; bez štítu 50 poškodenie |
| kryo + elektro | **Supravodič** | výboj do 6 strojov do 2,5 bunky, každému 20 a stav „nabitý“ |
| kryo + kyselina | **Krehkosť** | 6 s dostáva +30 % poškodenia; ak je zničený, praskne: 30 do 1,2 bunky a stav „leptá“ |
| elektro + kyselina | **Korózia** | natrvalo +20 % prijatého poškodenia (najviac 3×) a zruší tienenie |

Obrana strojov:
- **Pancier** – odpočíta sa z každého kinetického a výbušného zásahu (najmenej 1 poškodenie). Stavy a reakcie
  pancier ignorujú.
- **Štít** – druhá zásoba života, pohlcuje všetko poškodenie; obnoví sa po 2,5 s bez zásahu. Stavy sa nanášajú aj cez štít.
- **Tienenie** – stroj je voči jednej energii imúnny (stav sa nenanesie). Ruší ho Korózia.

## 7. Stroje

Život: `základ × násobok levelu × (1 + rast × (vlna − 1))`; násobok a rast sú v dátach levelu a ladia sa botom.

| Stroj | Život | Rýchlosť (bunky/s) | Zvláštnosť | Odmena | Škoda reaktoru |
|---|---|---|---|---|---|
| Dron | 30 | 1,2 | – | 5 | 1 |
| Skaut | 18 | 2,4 | rýchly | 5 | 1 |
| Roj | 8 | 1,6 | chodí po 8–12 kusoch | 1 | 1 |
| Tank | 110 | 0,7 | pancier 5 | 12 | 2 |
| Štítový nosič | 50 + štít 60 | 1,0 | štít | 12 | 2 |
| Opravár | 60 | 1,0 | lieči stroje do 1,5 bunky (nie seba) | 14 | 1 |
| Materská loď | 140 | 0,8 | po zničení vypustí 3 drony | 15 | 3 |
| Tienený variant | ako pôvodný | ako pôvodný | imunita na termo alebo kryo | +30 % | – |

Stroj sa smie objaviť až od levelu, kde je uvedený ako nový (kapitola 2), a potom vo všetkých ďalších.

Stĺpec Odmena platil do verzie 2. Od verzie 3 sa odmena za zničenie počíta z výnosu vlny (kapitola 8, Ekonomika).

Bossovia prichádzajú v poslednej vlne svojho levelu; ak boss dôjde k reaktoru, je to prehra:
- **Rušička (level 5):** každých 6 s impulz, ktorý na 2,5 s vypne veže do 2,5 bunky.
- **Kolos (level 8):** pancier 12 a štít, veľmi pomalý, každých 8 s vypustí 4 drony.
- **Jadro roja (level 10):** vždy tienené voči jednej energii, každých 7 s ju zmení (vidno podľa farby);
  pri 75 %, 50 % a 25 % života vypustí roj.

## 8. Vlny, kredity a tlak

- Prvú vlnu spustí hráč tlačidlom. **Každá ďalšia príde sama:** keď vyjde posledný stroj vlny, beží odpočet
  12 s do ďalšej. Vlny sa teda môžu prekrývať, keď hráč nestíha.
- **Privolať skôr:** tlačidlo spustí ďalšiu vlnu hneď a dá 2 kredity za každú ušetrenú sekundu.
- Pred vlnou a počas odpočtu hráč vidí zloženie ďalšej vlny (ikony a počty), pri viacerých bránach po bránach.
- Stavať, vylepšovať a predávať sa dá kedykoľvek, aj v pauze. Rýchlosť ×1 / ×2 / ×3.
- Kredity: štartové podľa levelu, výnos vlny (odmeny za zničené stroje + bonus po vlne), privolanie skôr, ložiská.
- **Ekonomika (verzia 3) – príjem určuje vlna, nie počet strojov.** Vo verzii 2 dával každý zničený stroj pevnú
  odmenu. Kto udržal všetko, mal stále viac kreditov a zvyšok levelu bol zadarmo; komu pár strojov ušlo, prišiel
  o príjem a rýchlo prehral. Malá zmena života strojov tak preklopila výsledok z „bez úniku“ na „prehra“.
  Nové pravidlá:
  - Každá vlna má v dátach levelu **výnos** (`income`): `základ + prírastok × (vlna − 1)` kreditov.
  - **40 % výnosu** sa rozdelí medzi stroje vlny ako odmena za zničenie, v pomere ich ceny v rozpočte vlny
    (tank dá viac než dron). Stroj, ktorý unikne, svoju časť nedá – inak hráč o nič neprichádza.
  - **60 % výnosu** je bonus po vlne. Vyplatí sa, keď z vlny nezostal na mape žiadny stroj (zničený alebo uniknutý).
  - Stroje vypustené počas boja (drony z materskej lode a Kolosa, roj z Jadra roja) odmenu nedávajú.
    Tienený stroj dáva rovnako ako netienený. Boss má vlastnú pevnú odmenu.
  - Kredity sa počítajú presne (aj zlomky), zobrazujú sa zaokrúhlené nadol. Súčet odmien vlny sedí s výnosom.
  - Privolanie skôr (2 kredity za sekundu) a ložiská (+6 za vlnu) ostávajú.
  - Výnos je nastavený tak, aby hráč, ktorý míňa priebežne, mal na konci levelu obsadené zhruba dve tretiny
    stavebných miest s niekoľkými vylepšeniami – nie všetko. Kredity majú chýbať až do poslednej vlny.
  - Keďže viac strojov už neznamená viac kreditov, **tlak sa robí rozpočtom vlny** (počet, zloženie, rozostupy,
    brány). Život rastie len mierne: stroj v poslednej vlne má najviac asi 4-násobok života z prvej vlny
    (levely 1–5) a asi 6-násobok (levely 6–10); bossovia zvlášť.
- **Tvar levelu:** štartové kredity stačia len na 2–3 lacné veže. Vlny 1–2 sú rozcvička, ktorú rozumný začiatok
  udrží bez úniku; od vlny 3 sa hráč musí rozhodovať (čo postaviť, kam, kedy použiť zásah). Špička je okolo
  60 % levelu a v poslednej vlne. Žiadna vlna nesmie byť „len na čakanie“ a žiadna nesmie byť stena.
- **Pocit zo streľby:** vo vlne 1 padne dron do ~2 s pod paľbou dvoch guľometov. Obtiažnosť sa robí počtom strojov,
  zložením, rozostupmi, rýchlosťou a bránami, nie nafúknutým životom.
- Témy vĺn (zmiešaná, nápor skautov, pancierová, rojová, štítová, opravárska) ostávajú; vlny levelu majú
  využívať to, čo level učí (napr. level 2 pancier, level 4 štíty).
- Level končí výhrou, keď vyšli všetky vlny a na mape nie je žiadny stroj.

## 9. Ovládanie a obrazovky

Texty v hre sú po slovensky.

- **Výber levelu:** 10 dlaždíc (číslo, názov, hviezdičky, zámok), súčet hviezdičiek, Pomocník.
- **Karta levelu:** náhľad mapy, dostupné veže a zásahy, „Nové:“ s krátkym vysvetlením, prepínač Normálny/Ťažký,
  najlepší výsledok, Hrať.
- **Mobil (na výšku):** celá mapa je vidno bez posúvania a nič nad ňou nepláva. Hore lišta: integrita, kredity,
  vlna x/n, rýchlosť, pauza, pomocník, menu. Dole dok s tromi riadkami: riadok vlny (odpočet, zloženie ďalšej vlny –
  ikony sa zalomia, nikdy nie sú orezané –, Privolať skôr), riadok zásahov (dve široké tlačidlá s nabíjaním) a
  riadok veží (všetkých 7 kompaktných kariet vidno naraz: ikona, krátky názov, cena).
- **Počítač (na šírku):** panel veží a zásahov na pravom boku. Klávesy: 1–7 veže, U vylepšiť, T cieľ,
  X predať alebo vrátiť (stlačiť dvakrát), Q a W zásahy, Enter alebo medzerník spustiť/privolať vlnu, P pauza,
  R rýchlosť, Esc zrušiť. Klávesy sú v pomocníkovi a ako malé značky na kartách a tlačidlách bočného panela.
- **Stavanie – ponuka priamo pri mieste (verzia 3).** Hráč sa sťažoval, že musí behať myšou medzi mapou, kartami
  veží a potvrdením na opačnom konci obrazovky. Preto sa všetko deje pri mieste, kam sa stavia:
  - Voľné stavebné miesta sú stále jemne zvýraznené, pod myšou výraznejšie.
  - Ťuknutie alebo kliknutie na voľné miesto otvorí okolo neho **kruhovú ponuku** dostupných veží (ikona a cena;
    na čo nie sú kredity, je stlmené). V strede alebo pri ponuke je malý štítok s názvom a cenou.
  - **Myš:** prejdenie nad ikonu ukáže na mape dosah a v štítku názov; **jedno kliknutie postaví**, bez ďalšieho
    potvrdenia. Klávesy 1–7 postavia vežu na miesto s otvorenou ponukou.
  - **Dotyk:** prvé ťuknutie na ikonu ju vyberie (dosah na mape, názov a cena v štítku, ikona sa zmení na ✓),
    **druhé ťuknutie na tú istú ikonu postaví**. Potvrdenie je teda presne tam, kde bol prst.
  - Ťuknutie mimo, Esc alebo pravé tlačidlo ponuku zavrie; ťuknutie na iné miesto ju presunie.
  - Ponuka sa vždy celá zmestí na plochu (pri okraji sa posunie dovnútra), nezakryje samotné miesto a drží sa
    mapy pri posune a priblížení. Dotykové ciele najmenej 44 px.
- **Poistka proti omylu:** vežu možno do 5 s herného času po postavení **vrátiť za plnú cenu** (ak nebola
  vylepšená). V ponuke veže je vtedy „Vrátiť“ namiesto „Predať“.
- **Opakovaná stavba (pôvodný spôsob ostáva):** karta v doku alebo klávesa 1–7 bez otvorenej ponuky vyberie typ,
  ktorý ostane vybraný. Myš: dosah sa ukazuje pod kurzorom a kliknutie na miesto hneď postaví. Dotyk: prvé
  ťuknutie na miesto ukáže náhľad s dosahom a ✓ pri mieste, druhé ťuknutie na to isté miesto alebo na ✓ postaví.
  Zrušenie: Esc, pravé tlačidlo alebo opätovné ťuknutie na kartu.
- **Veža:** ťuknutie na postavenú vežu ukáže jej dosah a kruhovú ponuku pri veži: **Vylepšiť** (cena; v štítku čo sa
  zmení), **Cieľ** (prepína Prvý / Posledný / Najsilnejší / Najbližší), **Predať** (+hodnota; potvrdí sa druhým
  ťuknutím na to isté tlačidlo) alebo Vrátiť. Štítok pri ponuke ukazuje názov, úroveň a hlavné čísla.
- **Žiadny veľký spodný panel.** Stavba ani veža už neotvárajú panel, ktorý zakrýva mapu, takže mapa sa kvôli nim
  neposúva. Posun a priblíženie mapy ostávajú. Na dotyku nič nezávisí od prejdenia myšou.
- Hra sa sama pozastaví, keď záložka nie je viditeľná.
- **Pomocník (?):** veže, zásahy, reakcie (neobjavené zakryté), obrana strojov, znaky mapy.
- **Koniec levelu:** výhra (hviezdičky, štatistiky, Ďalší level / Znova / Výber levelu) alebo prehra (Znova / Výber levelu).
- **Vzhľad:** tmavé sci-fi, vektorová grafika kreslená kódom. Farby energií sú všade rovnaké: termo oranžová,
  kryo tyrkysová, elektro fialová, kyselina zelená, kinetická/výbušná biela až sivá. Stavebné miesta sú jasne
  odlíšené od skaly; plošina, ložisko, magnetické pole a tunel majú vlastný vzhľad. Efekty sa pri poklese výkonu obmedzia.

## 10. Technika

- Čistý HTML, CSS a JavaScript (ES moduly). **Žiadne knižnice, žiadny build, žiadne obrázky ani zvukové súbory.**
- Statické súbory, `index.html` v koreni, **len relatívne cesty** (pobeží na GitHub Pages v podpriečinku).
- Herná plocha je Canvas, lišty a panely sú HTML/CSS.
- **Simulácia je oddelená od vykresľovania** a nepoužíva DOM: pevný krok 30/s, všetka náhoda cez generátor so
  seedom. Rovnaký level a rovnaké ťahy = rovnaký priebeh.
- Levely (mriežka, trasy, veže, zásahy, vlny, kredity, násobky) sú v dátach, nie v logike. Nový level = nový záznam.
- Ukladanie do `localStorage` s číslom verzie: postup kampane (hviezdičky v oboch režimoch), objavené reakcie,
  videné rady a rozohraný level (uloží sa pri štarte každej vlny a pri skrytí stránky; po návrate „Pokračovať“
  v pauze). Staré uložené dáta z verzie 1 sa bez chyby zahodia.
- Mobil: `viewport-fit=cover`, bezpečné okraje, `100dvh`, `touch-action: none` na ploche, stránka sa nesmie
  posúvať ani približovať, žiadne označovanie textu pri dlhom stlačení.

## 11. Vyváženie a testy

`node tools/bot.mjs` odohrá bez grafiky každý level v oboch režimoch viackrát (boty sa líšia náhodou vo voľbách)
a vypíše tabuľku: level × bot → výhry, priemerná zvyšná integrita, hviezdičky, vlna prvého úniku.

Boty: **lenivý** (minie len štartové kredity, potom nič), **naivný** (len guľomety, bez zásahov),
**bežný** (hrá ako bežný hráč, je hlavným meradlom), **rozumný** (mieša dostupné energie, stavia na dobré miesta,
vylepšuje, používa zásahy na hlúčiky).

**Bežný bot** (nový vo verzii 3): rozhoduje sa raz za ~5 s herného času a spraví najviac jednu vec. Miesto vyberá
náhodne z troch najlepších. Energie mieša, ale reakcie neplánuje. Vylepšuje, keď nemá kam stavať, a inak náhodne
v jednom prípade z troch. Nechá si náhodnú rezervu 0–40 kreditov. Zásah použije 3–8 s po nabití na miesto, kde je
práve najviac strojov, a v jednom prípade z piatich ho minie naslepo. Skôr vlnu neprivoláva.

Ciele v normálnom režime (podľa priority):
1. **Plynulosť – obtiažnosť nesmie byť na hrane.** Pri zmene života strojov o ±10 % sa úspešnosť bežného bota
   zmení najviac o ~20 percentuálnych bodov a priemerná zvyšná integrita najviac o ~2,5. V leveloch 2–10 skončí
   v krajnostiach (10/10 alebo prehra) dokopy najviac ~55 % pokusov bežného bota – zvyšok sú výhry s únikmi.
2. **Úspešnosť bežného bota:** level 1 aspoň 95 % (priemerná integrita 6–9), level 2 85–95 %, levely 3–5 65–85 %,
   levely 6–10 45–70 %. Tri ★ získa v leveloch 3–10 najviac v 15 % pokusov. Obtiažnosť levelov rastie.
3. **Rozumný bot** vyhráva v leveloch 3–10 o 10–25 percentuálnych bodov častejšie než bežný a tri ★ má v 20–50 %.
4. **Úniky po celom leveli:** u bežného bota aspoň polovica únikov v druhej a tretej tretine vĺn a aspoň pätina
   v poslednej tretine. Prvé dve vlny udrží bez úniku.
5. Lenivý bot: prvý únik najskôr vo vlne 2–3, prehra medzi 35 % a 60 % vĺn. Naivný bot prehrá levely 3–10.
6. Level trvá 6–9 minút (level 1 5–8, level 10 do 11 minút).
7. Ťažký režim: rozumný bot 20–50 % výhier, bežný 5–25 %. Násobky ťažkého režimu smú byť nastavené po leveloch.
8. Rozumný bot bez zásahov je zreteľne horší než so zásahmi; s jednou energiou tiež; v leveloch 6–10 bez zosilňovača.

`node --test tests/` overuje pravidlá: každú reakciu, pancier, štít, tienenie, prenos stavov raketou, zásahy,
tunel (nezasiahnuteľnosť), striedanie trás, delenie vlny medzi brány, neskoršie otvorenie brány, odpočet a
privolanie skôr, hviezdičky, odomykanie levelov, ťažký režim, platnosť všetkých 10 máp (mriežka ↔ trasy),
uloženie a načítanie, zhodu dvoch behov toho istého levelu.

## 12. Grafika

Prvá verzia vyzerala slabo: ploché štvorce, jednofarebná trasa, veže ako krúžok s čiarkou, stroje ako trojuholníky.
Cieľ je hra, ktorá na prvý pohľad vyzerá ako hotová sci-fi hra a pri každom výstrele a výbuchu „žije“.
Obrázkové súbory sa stále nepoužívajú; všetko kreslí kód, ale s vrstvami, tieňmi, svetlom a animáciou.

**Svetlo a paleta.** Svetlo svieti zľava zhora: všetko má svetlú hranu hore vľavo a tieň dole vpravo.
Základ je tmavá oceľová modrá, konštrukcie kolónie chladné sivomodré, energie žiaria svojimi farbami
(termo oranžová, kryo tyrkysová, elektro fialová, kyselina zelená), nepriatelia červení, reaktor tyrkysový.

**Vrstvy odspodu:**
1. **Okolie mapy:** hviezdne pole s hmlovinou (vykreslí sa raz), jemne sa hýbe; tmavšie okraje obrazovky.
2. **Podlaha kolónie:** kovové panely s jemnými špárami, nitmi, škrabancami a náhodne tmavšími dielmi; sem-tam
   káble, vetracie mriežky a svetielka (rozmiestnené podľa seedu levelu, aby každá mapa vyzerala inak).
3. **Skaly:** nepravidelné mnohouholníky s plochami rôzneho jasu a vrhnutým tieňom, nie štvorce.
4. **Trasa:** zapustený koridor s tmavším dnom, svetlými hranami a šípkami, ktoré plynulo bežia smerom k reaktoru.
   Brána je portál s pulzujúcim červeným svetlom a výstražnými pruhmi; zatvorená brána má zatiahnuté lamely.
   Magnetické pole sú pulzujúce oblúky nad koridorom. Tunel má rampu a osvetlený vjazd, nad ním panely podlahy;
   stroj v tuneli je vidno len ako pohybujúce sa svetlo pod mriežkou. Križovatka má vyznačený stred.
5. **Stavebné miesta:** kovové platne s rohovými značkami; pri vybranej veži jemne svietia. Plošina je vyvýšená
   so žltým lemom a tieňom, ložisko má kryštály rudy.
6. **Veže:** základňa + otočná hlava, tieň pod vežou, plochy s prechodom jasu, svetlo vo farbe energie.
   Každá veža má vlastnú siluetu a úroveň 2 a 3 je viditeľne mohutnejšia (nie len pásik).
   - Guľomet: dvojhlaveň, spätný ráz, záblesky, svetelné stopy striel.
   - Plameňomet: nádrže a tryska, prúd ohňa z častíc, ktorý sa vlní a tmavne do dymu.
   - Kryo žiarič: kryštálový emitor, mrazivý lúč a hmla.
   - Oblúková cievka: toroid s iskrením, blesk ako lomená žiariaca čiara s vetvením, každý raz iný.
   - Kyselinový mínomet: krátka široká hlaveň, strela letí oblúkom s tieňom na zemi, kaluž bublá.
   - Raketomet: kontajner s raketami, raketa s plameňom a dymovou stopou, výbuch s rázovou vlnou.
   - Zosilňovač: anténa, z ktorej idú pulzy k vežiam, ktoré zrýchľuje.
7. **Stroje:** odlíšiteľné siluety s tieňom, natáčajú sa v smere pohybu, majú motorovú stopu.
   Dron malý klzák, skaut štíhly šíp, roj drobné blikajúce bodky, tank s pásmi a pancierovými platňami
   (pri Tepelnom šoku opadnú), štítový nosič s bublinou štítu, ktorá sa pri zásahu zvlní, opravár so zeleným
   lúčom k opravovanému stroju, materská loď veľká s dokmi, tienený stroj má kovový lesk vo farbe imunity.
   Bossovia sú niekoľkonásobne väčší a majú vlastnú animáciu (Rušička – rázová vlna impulzu, Kolos – kroky a
   otvárajúce sa doky, Jadro roja – mení farbu a pulzuje).
8. **Stavy na strojoch:** horí = plamienky, mrzne = námraza a modrý nádych, nabitý = iskry, leptá = zelené kvapky.
   Zásah = krátke biele bliknutie. Zničenie = výbuch s úlomkami, rázová vlna a opálený fľak, ktorý vybledne.
9. **Reakcie:** každá má vlastný výrazný efekt (Tepelný šok praskanie a para, Výbuch ohnivá guľa, Plazma
   fialovobiely záblesk, Supravodič reťaz bleskov, Krehkosť ľadové črepy, Korózia zelená hmla) a názov.
10. **Orbitálne zásahy:** Termo úder je lúč zhora cez celú obrazovku, dopad, rázová vlna a krátky otras.
    Kryo impulz je rozpínajúci sa ľadový prstenec s kryštálmi.
11. **Reaktor:** animované jadro s rotujúcimi prstencami; s klesajúcou integritou mení farbu z tyrkysovej do
    červenej a iskrí. Pri úniku sa obrazovka otrasie a okraje bliknú načerveno.

**Rozhranie:** panely a karty so skleneným vzhľadom (jemný prechod, tenký svetlý okraj), ikony veží rovnaké ako
veže v hre, plynulé prechody medzi obrazovkami, úvod s animovaným pozadím a logom, dlaždice levelov s malou
mapou, pri výhre postupne dopadajúce hviezdičky. Čitateľnosť má prednosť pred ozdobou: trasa, stavebné miesta,
dosah a stroje musia byť vždy jasne rozoznateľné, aj na malom displeji.

**Technika:** statické veci (okolie, podlaha, skaly, trasa, platne) sa pri štarte levelu raz vykreslia do
pomocného plátna v rozlíšení displeja a potom sa len kopírujú. Žiary sú predkreslené prechody skladané
pripočítavaním (`lighter`), nie `shadowBlur` v slučke. Častice majú strop a kvalita sa pri poklese pod ~45
snímok/s sama zníži (menej častíc, bez dymu, bez otrasov). Pri nastavení „menej pohybu“ v systéme sa vypnú otrasy.
Simulácia sa nemení – grafika len číta jej stav a udalosti.

## 13. Neskôr (neprogramuje sa teraz)

Prototypy a špecializácie veží, velitelia, výskum za hviezdičky, nekonečný režim na prejdených mapách,
denná výzva, hudba s melódiou, inštalácia na plochu telefónu (PWA), ďalšie levely.

## 14. Zvuk

Hra bola doteraz úplne tichá. Zvuk má dať streľbe a výbuchom váhu a hráčovi povedať, čo sa deje, aj keď sa práve
pozerá inde (únik, nabitý zásah, príchod vlny). Signály, rozhranie a hukot sa skladajú v prehliadači cez Web Audio
(oscilátory, šum, filtre, obálky). **Streľba veží, výbuchy a zničenie strojov používajú nahrané zvuky** – skladané
verzie zneli umelo a lacno (pripomienka hráča, 5. 12. 2026), pozri „Nahrané zvuky (verzia 2)“ nižšie.

**Zásady**
- Zvuk sa spustí až po prvom ťuknutí hráča (pravidlo prehliadačov). Pri pauze a skrytej záložke stíchne.
- Tri vrstvy podľa dôležitosti:
  - **A – správy pre hráča** (vždy zreteľné): únik do reaktora, príchod bossa, dopad orbitálneho zásahu, reakcia,
    začiatok vlny, nabitý zásah, výhra a prehra.
  - **B – udalosti boja:** výbuchy, raketa, mínomet, zničenie stroja.
  - **C – textúra:** výstrely guľometu, plameň, kryo lúč, blesky cievky, klikanie v rozhraní. Tiché.
- **Nikdy to nesmie byť hluk.** Rovnaký zvuk sa nespustí častejšie než raz za ~50 ms, naraz hrá najviac ~20 hlasov,
  pri mnohých vežiach sa vrstva C stíši. Limity platia v skutočnom čase, takže pri rýchlosti ×3 nie je zvukov
  trojnásobok. Na výstupe je kompresor proti skresleniu. Každý zvuk má malú náhodnú zmenu výšky, aby neznel
  strojovo, a je jemne posunutý doľava či doprava podľa miesta na mape.

**Zvuky**
- Veže: guľomet (krátke suché ťuknutie), plameňomet (šum ohňa, kým strieľa), kryo žiarič (vysoký ľadový tón, kým
  strieľa), oblúková cievka (praskavý výboj), kyselinový mínomet (duté „tup“ pri výstrele, čľapnutie pri dopade),
  raketomet (svišť a výbuch), zosilňovač (bez zvuku).
- Stroje: zničenie (puknutie, väčší stroj hlbšie a dlhšie), zásah do štítu (cinknutie), opadnutie panciera,
  príchod bossa (hlboký roh), zničenie bossa (veľký výbuch s dozvukom).
- Reakcie – každá má vlastný krátky znak: Tepelný šok (prasknutie a syčanie pary), Výbuch (úder), Plazma
  (stúpajúci elektrický svišť), Supravodič (rýchla séria výbojov), Krehkosť (rozbité sklo), Korózia (škvrčanie).
- Orbitálne zásahy: Termo úder (krátke nabitie a mohutný dopad), Kryo impulz (ľadový náraz s doznievaním).
  Nabitie zásahu oznámi jemný tón.
- Reaktor: únik = poplašný úder (silnejší pri väčšej škode); pri integrite 3 a menej tichý pulzujúci poplach.
- Vlny: začiatok vlny (krátky signál), posledné 3 sekundy odpočtu (tiché tiknutia), koniec vlny (príjemný tón).
- Rozhranie: otvorenie ponuky, postavenie veže, vylepšenie, predaj, vrátenie, „nedá sa“ (málo kreditov).
- Koniec levelu: výhra – krátka fanfára a cinknutie za každú hviezdičku; prehra – klesajúci tón.
- **Hukot reaktora** (podklad): veľmi tichý hlboký hukot bez melódie, ktorý sa s klesajúcou integritou rozlaďuje.
  Dá sa vypnúť zvlášť.

**Nastavenie**
- V menu (≡): Efekty zap/vyp, Hukot zap/vyp, Hlasitosť (tichá / stredná / hlasná). Na počítači klávesa **M** vypne
  a zapne všetok zvuk a v hornej lište je tlačidlo reproduktora; na mobile je nastavenie len v menu.
- Nastavenie sa pamätá (vlastný kľúč v `localStorage`, profil hráča sa nemení). Predvolene sú efekty aj hukot
  zapnuté, hlasitosť stredná.

**Technika**
- Zvuk je vlastný modul (`js/audio/`), oddelený od simulácie aj kreslenia. Počúva tie isté udalosti simulácie ako
  efekty grafiky; simulácia sa kvôli zvuku nemení. Trvalé zvuky (plameň, kryo lúč, poplach) sa riadia stavom hry.
- Keď prehliadač Web Audio nemá alebo ho zablokuje, hra beží ďalej potichu a bez chýb.
- Overenie bez uší: každý zvuk sa dá vyrenderovať mimo reproduktorov (`OfflineAudioContext`) a skontrolovať, že
  nie je tichý, neskresľuje (špička pod 1,0) a trvá toľko, koľko má.

**Nahrané zvuky (verzia 2)**

Zdroj: balík **Kenney – Sci-Fi Sounds 1.0** (70 nahrávok, licencia CC0, opengameart.org/content/sci-fi-sounds).
Celý balík leží len lokálne v `tools/kandidati/ogg/` (git ho ignoruje). Do hry ide len výber, prevedený do **MP3**
(mono, 44,1 kHz, 96 kb/s – OGG na iPhone nemusí hrať) v priečinku `zvuky/`, spolu do ~300 kB.

- Tabuľka nahraných zvukov je na jednom mieste (`js/audio/samples.js`): súbor, hlasitosť, základná výška, najdlhšie
  trvanie. Výmena nahrávky = zmena jedného riadka a nové spustenie prípravy (`node tools/zvuky-priprava.mjs`),
  ktorá z originálov vystrihne úsek, pridá dobeh a uloží MP3.
- Nahrávky idú tou istou cestou ako skladané zvuky: vrstvy A/B/C, limity, kompresor, posun do strán, náhodná zmena
  výšky. Hlasitosť každej je nastavená tak, aby mix ostal vyvážený ako doteraz.
- **Záloha:** kým sa nahrávka nenačíta alebo keď sa načítať nedá (bez siete, chyba súboru), zahrá sa pôvodný
  skladaný zvuk. Hra kvôli zvuku nikdy nečaká a nikdy nespadne.
- Súbory sa sťahujú hneď po otvorení stránky (malé, na pozadí) a dekódujú po prvom ťuknutí hráča.
- Plameň a kryo lúč sú slučky z dlhých rovnomerných nahrávok; spoj slučky sa pri načítaní prelína, aby nelupol.
- Zničenie stroja je jedna nahrávka prehraná rôznou rýchlosťou: malý stroj vyššie a kratšie, veľký hlbšie a dlhšie.

| Zvuk hry | Nahrávka (predvolená) | Úprava | Náhradné možnosti na vypočutie |
|---|---|---|---|
| Guľomet | laserSmall_000 | najviac 0,16 s | laserSmall_003, laserSmall_002, laserSmall_004, impactMetal_004, impactMetal_002, laserLarge_003 |
| Oblúková cievka | laserSmall_001 | najviac 0,22 s | laserSmall_002, laserRetro_003, laserRetro_002, laserRetro_004, forceField_002 |
| Mínomet – výstrel | laserSmall_004 | najviac 0,30 s | impactMetal_001, impactMetal_003, lowFrequency_explosion_001, laserLarge_001, doorClose_000 |
| Kyselina – dopad | slime_000 | najviac 0,40 s | doorOpen_000, doorClose_002, slime_001 (úsek), impactMetal_000 |
| Raketomet – výstrel | thrusterFire_004 (úsek 0,4 s s nábehom a dobehom) | – | thrusterFire_000 (úsek), doorOpen_001, laserLarge_002, laserLarge_004 |
| Raketa – výbuch | explosionCrunch_001 | najviac 0,7 s | explosionCrunch_000, explosionCrunch_002, explosionCrunch_003, lowFrequency_explosion_001 |
| Zničenie stroja | explosionCrunch_000 | rýchlosť 1,5 (roj) až 0,85 (materská loď), 0,22–0,5 s | explosionCrunch_002, impactMetal_003, impactMetal_000, lowFrequency_explosion_001 |
| Zničenie bossa | explosionCrunch_004 | celé (2 s) | explosionCrunch_003, lowFrequency_explosion_000, explosionCrunch_001 |
| Termo úder – dopad | explosionCrunch_003 | celé (1,5 s) | explosionCrunch_004, lowFrequency_explosion_000, explosionCrunch_001 |
| Kryo impulz – dopad | forceField_000 | rýchlosť 1,3 | forceField_002, doorClose_001, lowFrequency_explosion_001, laserLarge_003 |
| Reakcia Výbuch | explosionCrunch_002 | najviac 0,6 s | explosionCrunch_000, lowFrequency_explosion_001, impactMetal_003 |
| Plameňomet (slučka) | thrusterFire_001 (úsek 3 s) | – | thrusterFire_003, thrusterFire_000, thrusterFire_002, thrusterFire_004 |
| Kryo lúč (slučka) | spaceEngineSmall_001 (úsek 3 s) | rýchlosť 1,5 | spaceEngineSmall_003, engineCircular_004, engineCircular_003, computerNoise_002 |

Nahrávky „laserRetro“ znejú ako stará hra, preto nie sú predvolené nikde. Ostatné zvuky (signály vĺn, únik, poplach,
reakcie okrem Výbuchu, štít, pancier, boss – príchod, rozhranie, koniec levelu, hukot) ostávajú skladané.

**Vývojová stránka** (`tools/zvuky.html`) dostane časť „Nahrané zvuky – výber“: pri každom riadku tabuľky tlačidlo
pre predvolenú nahrávku a pre každú náhradnú možnosť (prehraté s rovnakou úpravou ako v hre), pri vežiach aj „dávka“
(séria výstrelov v tempe veže). Náhradné možnosti sa čítajú z `tools/kandidati/`, takže fungujú len lokálne; na
GitHube stránka ukáže len predvolené. Výber nahrávok robí hráč podľa ucha – návrhár ani programátor zvuk nepočujú.

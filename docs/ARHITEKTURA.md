# Arhitektura

## Tok jedne snimke

1. Preglednik učita video, izvuče zvuk (16 kHz, mono) i dijeli ga na dijelove.
2. `asr.js` odredi redoslijed motora, `app.js` ih redom isprobava (`listen`).
3. Riječi s vremenima postaju titlovi (`core.js`: `wordsToSegs`), pa se filtriraju izmišljene riječi u tišini i ponavljanja (`dropSilentWords`, `collapseRepeats`).
4. Neobavezno: Gemini ispravlja tekst, a odbacuje prepravke koji se previše razlikuju od originala (`applyFixes`, prag 0,55).
5. Prevod (`translate.js`), uređivanje, izvoz (`render.js`).

## Okvir i izvoz (verzija 17)

Slika koju vidiš i izvoziš sastavljena je u `scene.js` (čiste funkcije, bez DOM-a, pokrivene testom `tests/test_scene.mjs`):

```
platno (format)  =  pozadina  +  video okvir (pomaknut, kadriran, zaobljen)  +  tekstovi  (+ titlovi, crta ih render.js)
```

* Svi položaji su razlomci platna, pa scena izgleda isto u 480p, 720p i 1080p. Formati: original, 9:16 (1080x1920), 1:1, 4:5, 16:9.
* "Original" s zadanim okvirom je **identitetna scena**: izvoz je tada tačno kao prije (stari put crtanja u `render.js`). Zato stari tokovi i testovi rade nepromijenjeni.
* Sadržaj videa uvijek prekriva okvir. Povećanje (zoom) i pomak određuju koji dio se vidi. Ugao okvira čuva oblik, stranica kadrira (`resizeBox`).
* `cleanScene` provjerava svaki ulaz koji ne dolazi iz koda (spremljeni projekti, predlošci): boje samo `#rgb` ili `#rrggbb`, naziv fonta samo bezopasni znakovi, najviše 12 tekstova po 300 znakova.
* Pregled u načinu scene crta `paintScene` na `#pvc`, a ručke i vodilice su sloj `#sceneUi`. Titlovi u pregledu ostaju HTML sloj preko slike, a pri izvozu ih crta `render.js` (`mapAnchor` preslikava položaj titla s videa na platno).
* **Skraćivanje**: `S.trim = {a, b}` u sekundama klipa. Izvoz uzima raspon `od = pomak klipa + a`, trajanje `b - a`. Vremena titlova se ne mijenjaju, a SRT se reže funkcijom `cutRange`.
* **Spremanje**: projekt se pamti po nazivu, trajanju i početku klipa (`projKey`), uključujući scenu i skraćivanje. Predlošci okvira (najviše 8, slika do 900000 znakova) i "pamti okvir" imaju svoje ključeve.
* **Ključevi** mogu ostati samo u `sessionStorage` (`SET.noKeep`). Adrese ASR i HF Workera prolaze `okHost` (https, ili http samo za localhost).

## Povlačenje, poništavanje i zone (verzija 18)

* **Povijest** (`HIST = {stack, idx}` u `app.js`): svaki korak je tekstualni snimak stanja (`stateStr`: titlovi, stil, zaklone, scena, skraćivanje, zona). Prvi snimak je stanje poslije prvog prepoznavanja, pa Poništi nikad ne briše sve titlove. Odgođeno spremanje (500 ms) ne dira korake za Vrati. Ctrl+Z u tekstualnom polju pripada polju dok ono ima šta poništiti, a inače uređivaču.
* **Skraćivanje** se crta samo iz `renderTrim()` (osjenčeni dijelovi, okvir, ručke, tekst). Za cijeli klip se ništa ne crta. Povlačenje ide kroz `trackPointer`, koji prati miš na prozoru i prekida se na Escape, gubitak fokusa i `pointercancel`.
* **Titlovi na slici**: `style.x` je položaj sredine zone (razlomak širine), `style.bottom` razmak od dna, `style.size` veličina slova. `render.js: captionZone` je jedino mjesto gdje se to računa, pregled i izvoz ga dijele. Pomaknuta zona se sužava da ostane unutar slike (ili unutar zone aplikacije), najmanje na 24 posto širine (`captionXRange`). Bez `x` ponašanje je kao prije. Položaj pripada projektu, ne zadanom stilu ni predlošku. Test: `tests/test_scene.mjs`.
* **Zone aplikacija** (`scene.js: SAFE`, `safeFor`): udjeli slike koje treba ostaviti slobodnim (gore, dolje, desno). Meta za oglase objavljuje 14, 35 i 6 posto, vrijednosti za TikTok i Shorts su zaokružene iz uputstava za autore i označene kao približne. Titlovi se drže unutar zone (`style.safe`).
* **Blokovi na vremenskoj liniji**: titlovi (`captions.js: shift, moveEdge`), zaklone i naslovi (`dragSpan` u `app.js`) imaju isti model: povuci blok da ga pomjeriš (trajanje ostaje), povuci rub da promijeniš početak ili kraj (najmanje 0,3 s), klik bez pomaka samo označi i pomjeri pokazivač.
* **Sinkronizacija** (`sync.js`): omotač jačine zvuka, maska govora s histerezom, traženje jednog zajedničkog pomaka (najviše 1,5 s) pa pomjeranje granica na početke i krajeve govora. Primjenjuje se prije `retimeSegs` i samo kad je dobit jasna (`minGain`, `minCover`). Pokriveno sintetičkim zvukom u `tests/test_sync.mjs`. Nije provjereno na stvarnom govoru.
* **Prevod** (`core.js: translateSegs`): titlovi jedne rečenice šalju se zajedno, ali svaki u svom redu, i svaki titl dobije svoj red prijevoda (`byLines`), pa prijevod ostaje uz riječi koje se u tom trenutku čuju. Samo ako prevodilac ne zadrži redove, prevedena grupa se dijeli razmjerno dužini (`splitBack`). Da li Google uživo zadržava redove nije provjereno iz ove okoline (testovi koriste lažni odgovor u obliku Googleovog); ako ne zadrži, radi rezerva kao ranije, neuspjeli dijelovi se ponavljaju u više krugova s pauzom, a slabiji motor (MyMemory) tek u drugom krugu. Titlovi prevedeni slabijim motorom dobiju oznaku (`seg.eng`) i upozorenje.

## Sigurnost

| Mjera | Gdje | Provjera |
|---|---|---|
| Politika sadržaja (CSP), `nosniff`, zabrana okvira, `Referrer-Policy`, `Permissions-Policy` | `public/_headers` | UI test pokreće cijeli tok pod tom politikom i traži nula povreda |
| `nosniff` na odgovorima Workera | `worker/index.js` | `tests/test_worker.mjs` |
| Tekst korisnika samo kao `textContent` | `app.js` | UI test s HTML sadržajem u naslovu |
| Provjera spremljenih scena i predložaka | `scene.js` | `tests/test_scene.mjs` |
| Ključ u zaglavlju (`x-goog-api-key`), ne u adresi | `app.js` | UI test |
| Zabrana nesigurnih adresa servera | `okHost` | UI test |

Nije provjereno: ponašanje politike sa stvarnim `cdn.jsdelivr.net`, Hugging Faceom i Groqom (testovi koriste lažne odgovore u istoj domeni), te da li Cloudflare Workers Builds na tvom računu primjenjuje `_headers` (po dokumentaciji treba, ali se potvrđuje otvaranjem stranice i pregledom zaglavlja u alatima preglednika).

## Uređivanje (verzija 16)

* Lista titlova prikazuje jedan red po titlu (vrijeme, tekst, upozorenja). Klik otvara uređivač tog reda, a otvoren je samo jedan odjednom.
* `captions.js` su čiste funkcije bez DOM-a: `warnings` (prazan titl, više od 20 znakova u sekundi, kraće od 0,7 s, preklapanje sa sljedećim), `autoFix` (preklapanje rješava skraćivanjem ranijeg titla, prekratke i prebrze širi u slobodno vrijeme, tekst nikad ne dira), `countMatches` i `replaceAll` (doslovno traženje, bez regularnih izraza), `shift` i `moveEdge` (povlačenje bloka i ruba na vremenskoj liniji, Alt+strelice).
* `wave.js` računa najjači uzorak po stupcu za valni oblik. Zvuk se dekodira jednom (`getAudio` dijeli isti poziv između prepoznavanja i valnog oblika), a za datoteke veće od 300 MB valni oblik se preskače.
* Prag od 20 znakova u sekundi je izbor autora aplikacije, ne standard. Mijenja se u `captions.js` (`CPS_MAX`).

## Pametno klipovanje

1. `finder.js` pronalazi kandidate samo po jačini zvuka (bez razumijevanja sadržaja), počevši i završavajući na pauzama.
2. `clipper.windows` odredi koliko se granica svakog klipa smije pomjeriti (najviše 8 s, a između susjednih klipova najviše pola razmaka), da se klipovi nikad ne preklope.
3. Govor se prepoznaje samo u tim dijelovima zvuka (cijeli video se ne šalje). Za 5 klipova od po 45 do 150 s to je oko 5 do 14 minuta zvuka (uz rezervu od po 8 s sa svake strane), a na Cloudflareu oko 2 do 6 posto dnevne količine, računato po 46,63 neurona za minutu zvuka.
4. `clipper.snapClip` pomjera početak i kraj na najbliži početak i kraj rečenice (interpunkcija ili pauza od sekunde i više). Ako bi klip postao prekratak ili predug, ostaje original.
5. Ako postoji Gemini ključ, jedan upit daje ocjenu od 1 do 10 i naslov za svaki klip. Tekstovi su u upitu samo podaci, a odgovor se čita samo kao brojevi i kratak naslov bez oznaka. Redoslijed ide po ocjeni, a bez ključa po zvuku.
6. Prepoznate riječi se pamte uz klip (u pregledniku), pa otvaranje klipa ne troši prepoznavanje ponovo.

Klipovi bez ijedne prepoznate riječi izostavljaju se iz spiska.

## Motori za prepoznavanje

| Motor | Gdje radi | Dijelovi | Napomena |
|---|---|---|---|
| groq | Groq API iz preglednika | 120 s, 2 istovremeno | samo uz vlastiti ključ |
| cloudflare | Worker (`/api/asr`), Workers AI, Whisper large v3 turbo | 40 s, 4 istovremeno | zajednička dnevna količina |
| local | Whisper u pregledniku (transformers.js, WASM) | cijeli zvuk | uvijek zadnja rezerva |

Zadani redoslijed: groq (ako ima ključ), cloudflare, local. Motor koji zataji odmara 15 minuta u toj sesiji. Motor kojem je potrošena dnevna količina odmara do sljedeće ponoći po UTC (Cloudflare) ili koliko javi Groq, najmanje 30 minuta. Stanje se čuva u pregledniku (`ss_cool`).

## Worker

Jedan Worker poslužuje stranicu (datoteke iz `public/`, Cloudflare ih odgovara prije izvršavanja koda) i tri putanje:

* `GET /api/health` vraća `{ok, hasAI}`. Stranica ga pri pokretanju zove da sazna da API postoji.
* `POST /api/asr` prima WAV kao base64 tekst, uz `?language=xx` i `?prompt=` (rječnik imena, do 400 znakova).
* `GET /api/hf/<putanja>` prosljeđuje samo datoteke modela `onnx-community/whisper-(tiny|base|small)_timestamped` s Hugging Facea.

Ako `/api/health` nije dostupan (stariji raspored), stranica traži odvojene Workere `asr-proxy` i `hf-proxy` istog računa. Adrese se mogu ručno upisati u Postavkama.

## Poznate granice

* Zaglavlje `Origin` se može lažirati van preglednika, pa Worker ne štiti dnevnu količinu od odlučnog zlonamjernika.
* Cloudflareov odgovor nema `words` na vrhu, vremena riječi su u `segments[].words`. `A.partWords` čita oboje (prvo `words`, zatim riječi iz segmenata, zatim raspoređuje tekst segmenta po trajanju, zatim cijeli tekst). Zato testni lažni odgovor ima oblik pravog (`cf_answer`). Nije provjereno protiv tvog Workera uživo.
* Nije provjereno u stvarnom radu: prihvata li Cloudflare model `initial_prompt`, vraća li jezik, i tačnost za bosanski. Provjerava se pokusnim klipom.
* Prevod preko Googleove adrese `translate.googleapis.com/translate_a/single?client=gtx` je neslužbena adresa bez jamstva da će raditi. Rezerve su MyMemory i Gemini.

## Povlačenje titlova preko susjednih

`Cap.coverPlan` računa šta rub koji se povlači radi sa susjedima (skraćuje ih do najmanje 0,2 s, a ono što pokrije u cijelosti označi za spajanje), `Cap.mergeCovered` pri otpuštanju spaja tekstove i prijevode po redoslijedu, a `Cap.moveRange` ograničava pomjeranje cijelog bloka na prostor između susjeda. Cijela radnja je jedan korak u historiji (Ctrl+Z), Esc vraća stanje prije povlačenja.

## v21: jedan ekran za uređivanje

* `icons.js`: linijske ikonice; `paintIcons` ih crta u elemente s `data-ic`. Natpisi dugmadi su u unutrašnjem `<span data-i>`, a opis za miš i čitače ekrana daje `data-ia` (title i aria-label).
* Traka s ikonicama (`#rail`, klasa `tabs`) otvara panele `lines`, `look`, `text`, `frame`, `fx`, `bg`, `hide`. Tekstovi i pozadina imaju svoje panele (ranije su bili u Okviru).
* Koraci su tri: Otvori, Uredi, Izvezi (`setStep`).
* Klip iz "Pronađi klipove" se otvara unutar cijelog snimka (v22; u v21 je bilo 30 s prije i poslije), a vremenska linija se uveća na njegov dio (`zoomToTrim`, najveći zum oko 15 s preko cijele širine); `S.trim` označava sam klip, `S.video.clipS/clipE` čuvaju njegove granice, a ključ projekta koristi `clipS`, pa se stari sačuvani projekti nalaze i pomjere (`shiftSaved`). Prepoznaje se samo označeni dio (`hearRange`, `segsFromWords`). `S.rec` pamti šta je prepoznato; kad korisnik povuče rub dalje, `extendHeard` prepozna i prevede samo dodani dio, a postojeći titlovi ostaju.
* Titl smije ispod zone aplikacije: `style.yFree` (postavlja ga povlačenje ili klizač), a zona se samo zažuti (`captionInAppZone`).
* `scene.fx = {filter, amt, kb}`: filter boje (`Sc.filterCss`) i pokret kamere (`Sc.kbScale`) crtaju se u `drawSceneFrame`, isto u pregledu i izvozu. Scena s filterom ili pokretom nije više "identitet", pa ide kroz platno.
* Pozadina tipa `clip`: drugi video (`bgClip`), bez zvuka, u krug; prati glavni video (`syncBg`) u pregledu i u oba načina izvoza. Ne čuva se u pregledniku.
* Animacija `type` (kucanje): `typeCount`, `typedLines` u `render.js`, a pregled otkriva slova po slovo.
* Meniji na desni klik (`ctxMenu`) za titl, tekst, zaklonu i sliku; prečice S, Delete, Ctrl+D; magnet (`SET.snap`) lijepi rubove titla uz kursor, susjede i granice reza; zum vremenske linije (`setTlZoom`, Ctrl+točkić).
* Nije provjereno u pravom pregledniku korisnika: tečnost pozadinskog videa na slabijem računaru i podrška za `ctx.filter` u Safariju (Chrome i Edge je imaju).

* v23: `scene.hideVideo` sakriva sliku snimka (zvuk ostaje): `drawSceneFrame` crta samo pozadinu i tekstove, a ručke videa se ne prikazuju. Prekidač je u panelu Video i u meniju na desni klik.
* v23: ručke okvira videa su unutar okvira (mogu se uhvatiti i kad video zauzima cijelu sliku); tekst ima četiri ugaone ručke za veličinu slova; titl se lijepi za sredinu slike vodoravno i okomito (dvije roze linije), a povlačenje kreće od stvarnog položaja titla.
* v24: izvoz sakrivenog videa ne dekodira sliku snimka (crta kadrove po vremenu, oko 6 puta brže u testu); brzina puštanja kod izvoza ide do 3x dok se ne izgubi nijedan kadar snimka (preskočen kadar spušta brzinu); traži se hardverski koder (prefer-hardware), a softverski je rezerva.

## v25: moduli, rezanje, više jezika, dugi snimci

* Novi moduli: `ui/modal.js` (`ask`, vlastiti prozor za pitanja umjesto `confirm` i `prompt`), `ui/numfield.js` (`enhanceRanges`: svaki klizač postaje polje [−] vrijednost [+], vuče se mišem, točkićem ili strelicama, dvoklik za upis), `ui/tour.js` (kratki obilazak sa svjetlom na jednom dijelu ekrana), `features/projects.js` (lista sačuvanih projekata, projekt u fajl i iz fajla), `features/cuts.js` (izrezani dijelovi: `keptPieces`, `outTime`, `mapItems`), `features/usage.js` (dnevna potrošnja po motoru), `features/audioread.js` (čitanje zvuka dio po dio). `app.js` ih samo povezuje s ekranom.
* Rezanje: `S.cuts` su dijelovi klipa koji se preskaču u pregledu (`X.skipTo`), u izvozu (`pieces` u `renderOffline` i `recordRange`, zvuk preko `soundPieces`) i u SRT-u (`X.mapItems`). Rezovi su u historiji i u sačuvanom projektu.
* Više jezika: titlovi na videu su u `g.tr` (jezik `S.tgtLang`), ostali jezici u `g.x[jezik]`. `showLang` zamijeni mjesta, `translateAll(..., toLang)` prevodi kopiju u dodatni jezik. SRT izvoz pravi jedan fajl po jeziku.
* Isticanje riječi po stvarnom vremenu: `segsFromWords` čuva vremena riječi u `g.w`, `buildCues` ih daje titlu (`cue.wt`) kad se prikazani tekst poklapa s izgovorenim, a animacije `karaoke`, `words` i `boxhl` ih koriste. Za prevedeni tekst vremena riječi ne postoje, pa se tada riječi raspoređuju po dužini.
* Dugi snimci: `readSound` (mediabunny, MPL-2.0, `js/vendor/mediabunny.min.mjs`) čita fajl u komadima i dekodira samo traženi dio, pravo u traženu brzinu uzorkovanja (`makeResampler`). Za prepoznavanje se cijeli snimak drži kao 16 kHz mono (oko 115 MB po satu), a za izvoz samo dijelovi klipa kao 48 kHz stereo (oko 23 MB po minuti). Ako preglednik ne može dekodirati fajl na ovaj način, koristi se stari `decodeAudioData`, ali samo do 1,2 GB.
* Grupni izvoz: označeni prijedlozi se otvaraju jedan za drugim (`S.quietOpen` preskače pitanja), dobiju titlove i izvoze se postavkama zadnjeg izvoza (`SET.lastEx`, `exportVideo`).
* Granice koje aplikacija navodi (snimak do oko 3 sata, klip do 30 minuta) su procjene iz potrošnje memorije iznad, nisu izmjerene na slabijem računaru.

## v26: navigacija, trake slike i zvuka, efekti

* Navigacija: svaka promjena ekrana je korak u historiji preglednika (`history.pushState` u `showView`), pa dugme Nazad vodi na prethodni ekran. `popstate` vraća ekran; Naprijed u uređivač ponovo otvara zadnji klip (`S.lastEd`). Klik na naziv aplikacije (`#brandHome`) vodi na početak.
* Prvo pokretanje (`FIRST_RUN`: ništa nije sačuvano): prozor za jezik, pa obilazak početnog ekrana. Dio obilaska za uređivač se pokaže jednom, kad se uređivač prvi put otvori (`SET.touredEd`).
* Ime koje korisnik da snimku čuva se u `ss_titles` (ključ: ime fajla i trajanje), a sačuvani rad ostaje pod pravim imenom fajla. `baseName()` daje ime izvezenih fajlova.
* `features/audiofx.js`: `S.av = {aud, pic, gain, fin, fout, norm, music}`. Red Slika i red Zvuk na vremenskoj liniji imaju svoje rubove (`dragAv`). Pregled mijenja `vid.volume` (najviše 100 %), a izvoz u `finishSound` primjenjuje cijelu obradu (`processSound`: jačina do 300 %, pojačavanje i stišavanje, ujednačavanje, muzika u krug koja se stiša pod titlovima, meko ograničenje). Stariji način izvoza (MediaRecorder) zadržava samo jačinu.
* Muzika se ne sprema u preglednik (kao pozadinski video); poslije ponovnog otvaranja projekta treba je dodati opet.
* `scene.crop {l, t, r, b}` reže rubove snimka prije smještanja u okvir (`cropRect`). `scene.fx` ima ulaz i izlaz slike (`vin`, `vout`, `vdur`, `vidAnim`), vinjetu, zrno i podrhtavanje (`drawOverlays`, `shakeAt`) i 6 novih filtera. Tekstovi imaju izlaznu animaciju (`out`, `textOut`).
* Titl na slici: klik ga označi (okvir i ručke ostaju vidljivi), ugao mijenja veličinu slova a sredina titla ostaje na mjestu, bočne ručke mijenjaju broj slova u redu. Pomjeranje cijelog titla na vremenskoj liniji gura susjede (`Cap.pushMove`) umjesto da stane.

## v27: navigacija, Elementi, efekti, ekran klipova

* Navigacija: `NAV.stack` prati unose u historiji preglednika. Prelaz na ekran koji je već iza (npr. dugme "Nazad na klipove" ili logo) ide nazad kroz historiju (`history.go`), pa Nazad nikad ne vraća na ekran koji je osoba upravo napustila. Dok nešto radi ili je otvoren prozor, Nazad ne mijenja ekran. Pri izlasku iz uređivača poruka kaže gdje je sačuvan rad.
* `stickers.js`: Elementi su naslovi s `kind: "sticker"` (deset animiranih naljepnica, sve nacrtane u kodu) ili `kind: "image"` (vlastita slika, smanjena na najviše 640 px, čuva se u projektu kao data URL). Pomjeraju se, animiraju i imaju vrijeme kao naslovi. Logotipi drugih firmi namjerno nisu uključeni.
* Novi efekti u `scene.fx`: `glitch`, `vhs`, `leak` (svjetlosni odsjaj), `bars` (kino trake: 2.39:1 za široki kadar, tanje za uspravni) i `punch` (zum na početku svake rečenice, iz `capStarts`). Nove animacije titlova i naslova: `slam`, `shake`, `rise`.
* Vremenska linija: red Slika prikazuje sličice videa (`buildFilm`), red Zvuk talas i ručke za pojačavanje i stišavanje. Okvir klipa ima natpis s vremenima, a za klip iz dugog snimka iznad je traka cijelog snimka (`renderClipPlace`). Otvoreni titl je označen na liniji (`markSelCap`).
* Ekran klipova: tri koraka na vrhu, prijedlozi po vremenu kao početna vrijednost, klik na traku snimka bira prijedlog na tom mjestu (`selectCand`), a pregled označava prijedlog koji se pušta.

## v28: paneli u svojim fajlovima, projekti na serveru, okvir videa

* `public/js/panels/`: sedam dijelova uređivača premješteno je iz `app.js` u svoje module (zvuk, izrez, efekti, animacije naslova, elementi, jezici, AI kartica). Svaki ima `init(deps)`, a `app.js` mu na startu daje tačno ono što koristi (`PANEL_DEPS`, spisak izračunat parserom). Funkcije koje ostatak `app.js` poziva ostale su pod istim imenom kao omotači. Ostatak `app.js` se dijeli istim putem, dio po dio.
* Projekti na serveru: `worker/index.js` ima `/api/sync` (D1 baza vezana kao `DB`, vidi komentar u `wrangler.jsonc`), `features/cloud.js` je klijent. Na server ide samo projekat (bez videa), pod ličnim ključem od 32 znaka; server čuva samo SHA-256 otisak ključa. Najviše 400 KB po projektu i 200 projekata po ključu. Bez D1 veze stranica kaže da čuvanje na serveru nije uključeno.
* `scene.main`: u okviru videa može biti originalni snimak, slika (čuva se u projektu) ili drugi video (ne čuva se). Okvir, izrez i efekti rade na onome što je u okviru; zvuk je uvijek iz snimka. Kad videa nema u okviru, filter boje ide na pozadinu.
* `av.shift`: zvuk se može pomjeriti u vremenu prema slici (srednji dio reda Zvuk). Pregled tada utiša video i pušta zvuk iz skrivene kopije; izvoz čita svaki dio s pomjerenog mjesta (`clipSound`).
* Makaze: dio se za uklanjanje označava samo kad su makaze uključene; inače prevlačenje po redu Snimak samo pomjera kursor. Delete briše ono što je zadnje izabrano (titl, naslov ili element, zamagljivanje).
* Plejer: skok 5 s, traka klipa s vremenom pod mišem, jačina pregleda, cijeli ekran (F). Zatvoren prozor zaustavlja svoj video.

## v29: vremenska linija kao u montažnim programima, jasniji pregled i izvoz

* Redovi ispod Slike i Zvuka prave se u kodu (`tlRows`, `features/lanes.js`): Titlovi, Naslovi, Elementi, Efekti, Zamagli. Blokovi koji se preklapaju idu jedan ispod drugog, pa je svaki vidljiv i klikabilan. Vremenska linija se pomiče gore i dolje u svom okviru.
* Red Efekti (`panels/fxtrack.js`): svaki uključeni efekat je blok. `scene.fx.rng` čuva vrijeme efekta `{ k: [od, do] }` (`cleanRanges`, `fxAt` u `scene.js`); bez vremena efekat radi cijeli klip. Ulaz, izlaz i spori pokret kamere su blokovi bez povlačenja.
* Izbor: `S.lastPick` zna i za efekat (`selFx`) i video u okviru (`selMain`). Delete na videu sklanja ga iz okvira (zvuk ostaje) i otvara izbor slike ili videa umjesto njega (`deleteMain`). Traka alata prikazuje šta je izabrano (`renderSelChip`); klik otvara iste opcije kao desni klik. Desni klik postoji i na redovima Slika i Zvuk i na prijedlozima klipova.
* Pregled na videu: prelazak mišem preko pločice efekta, filtera, animacije ili brzog stila pokazuje izbor na samom videu (`hoverTry`); prava izmjena je tek na klik.
* Titl može imati svoj izgled (`seg.own`: boja, veličina, kutija; `cleanOwn` u `core.js`), preko izgleda svih titlova, i u pregledu i u izvozu.
* Fontovi: 19 besplatnih fontova (SIL OFL 1.1, paketi Fontsource sa npm, samo latinica i proširena latinica), `ui/fontpick.js` za izbor, `ensureFont` prije izvoza.
* Plejer aplikacije (`ui/player.js`) za pregled klipa, izvoz i probni klip; vrijeme u uređivaču broji od početka klipa. Talas zvuka pokazuje glasnoću (RMS), i za duge snimke.
* Prije rada: izbornik kaže kako se prepoznaje govor i ko prevodi (zadano "najbolji dostupan": Gemini s ključem, inače Google), uz "ne pitaj više". Jezik aplikacije je i u zaglavlju.
* Projekti na serveru: prikaz zauzetog mjesta (200 projekata po 400 KB po ključu) i automatsko čuvanje otvorenog projekta nekoliko sekundi nakon izmjene.
* Klizači mijenjaju vrijednost točkićem samo kad su kliknuti, pa skrolanje panela ništa ne mijenja.

# Arhitektura

## Tok jedne snimke

1. Preglednik učita video, izvuče zvuk (16 kHz, mono) i dijeli ga na dijelove.
2. `asr.js` odredi redoslijed motora, `app.js` ih redom isprobava (`listen`).
3. Riječi s vremenima postaju titlovi (`core.js`: `wordsToSegs`), pa se filtriraju izmišljene riječi u tišini i ponavljanja (`dropSilentWords`, `collapseRepeats`).
4. Neobavezno: Gemini ispravlja tekst, a odbacuje prepravke koji se previše razlikuju od originala (`applyFixes`, prag 0,55).
5. Prevod (`translate.js`), uređivanje, izvoz (`render.js`).

## Uređivanje (verzija 16)

* Lista titlova prikazuje jedan red po titlu (vrijeme, tekst, upozorenja). Klik otvara uređivač tog reda, a otvoren je samo jedan odjednom.
* `captions.js` su čiste funkcije bez DOM-a: `warnings` (prazan titl, više od 20 znakova u sekundi, kraće od 0,7 s, preklapanje sa sljedećim), `countMatches` i `replaceAll` (doslovno traženje, bez regularnih izraza), `shift` i `moveEdge` (povlačenje bloka i ruba na vremenskoj liniji, Alt+strelice).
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
* Nije provjereno u stvarnom radu: prihvata li Cloudflare model `initial_prompt`, vraća li jezik, i tačnost za bosanski. Provjerava se pokusnim klipom.
* Prevod preko Googleove adrese `translate.googleapis.com/translate_a/single?client=gtx` je neslužbena adresa bez jamstva da će raditi. Rezerve su MyMemory i Gemini.

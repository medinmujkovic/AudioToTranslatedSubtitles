# Subtitle Studio

Alat za pripremu kratkih videa i klipova iz predavanja, sve u pregledniku. Prevučeš snimak, izabereš format (9:16, 1:1, 4:5, 16:9), pozadinu i naslove, skratiš ga mišem, po želji aplikacija prepozna govor (Whisper) i prevede ga, a izvoz je MP4 sa ili bez titlova, ili samo SRT. Video ne napušta tvoj računar.

## Kako radi

* **Prepoznavanje govora** ima tri motora. Zadano ih program sam bira i redom isprobava: Groq (samo ako uneseš vlastiti besplatni ključ), zatim Cloudflare Workers AI, a na kraju model na tvom računaru (Whisper u pregledniku). Ako jedan zataji ili potroši dnevnu besplatnu količinu, preuzima sljedeći. U Postavkama se može izabrati i jedan određeni motor.
* **Ispravak teksta** (nije obavezan) radi Gemini s vlastitim besplatnim ključem. Ispravak ne smije mijenjati smisao: preveliki prepravci se odbacuju, a original se može vratiti jednim dugmetom.
* **Prevod** ide kroz ugrađeni prevodilac preglednika (ako postoji), Google, MyMemory ili Gemini.
* **Dugi snimci** (preko 8 minuta) otvaraju spisak prijedloga klipova. Običan prijedlog traži žive dijelove po zvuku. **Pametno klipovanje** nakon toga prepozna govor samo u tim dijelovima, pomakne granice na početak i kraj rečenice, a uz Gemini ključ klipove ocijeni i imenuje. Prepoznate riječi se pamte, pa otvaranje klipa odmah daje titlove.
* **Okvir (scena)**: format slike, pozadina (boja ili tvoja slika), video kao pokretni i kadrirani okvir, do 12 tekstova s animacijom. Sve se radi mišem. Okvir se može spremiti kao predložak i pamtiti za sljedeći klip. Detalji u [docs/ARHITEKTURA.md](docs/ARHITEKTURA.md).
* **Jedan ekran za uređivanje** (v21): lijevo traka s ikonicama (Titlovi, Stil, Tekst, Video, Efekti, Pozadina, Zaklone), desno samo postavke izabranog, gore tri koraka (Otvori, Uredi, Izvezi) i jedno svijetlo dugme Izvezi. Desni klik na titl, tekst, sliku ili blok na vremenskoj liniji otvara meni. Prečice S (podijeli), Delete, Ctrl+D (dupliraj), magnet za lijepljenje rubova i zum vremenske linije (Ctrl+točkić).
* **Efekti**: osam filtera boje s jačinom, lagani pokret kamere kroz klip i animacije titlova (iskakanje, pojavljivanje, klizanje, isticanje riječi, kucanje slovo po slovo). Vide se u pregledu i u izvozu.
* **Pozadina**: boja, slika, zamućeni isti video ili drugi video koji se vrti u krug bez zvuka. Spušta se mišem na sliku ili u panel Pozadina. Drugi video se ne čuva u pregledniku. Sam snimak se može sakriti (ostaje samo njegov zvuk), pa se vidi samo pozadina, tekstovi i titlovi.
* **Skraćivanje i produžavanje** označavanjem početka i kraja na vremenskoj liniji (ili tasterima I i O). Klip iz "Pronađi klipove" se otvara unutar cijelog snimka, pa mu se granice mogu povući bilo gdje; dodani dio se sam prepozna i prevede. Izvoz i SRT sadrže samo označeni dio.
* **Povlačenje kao u drugim alatima**: titlove na slici povlačiš u svim smjerovima (uglovi mijenjaju veličinu slova, dvostruki klik vraća na sredinu), zaklone i naslove povlačiš na slici, a svaki blok na vremenskoj liniji (titl, zaklona, naslov) pomjeraš u vremenu, rubovima mijenjaš početak i kraj. Razmak pokreće video, Delete briše zaklonu ili naslov, Ctrl+Z i Ctrl+Y poništavaju i vraćaju.
* **Zone aplikacija za 9:16**: iznad slike su dugmad formata, a za 9:16 se prikažu zone koje TikTok i Instagram prekrivaju. Titlovi su zadano izvan njih; kad ih povučeš niže, zona se samo zažuti kao upozorenje. Brojevi su približni (Meta objavljuje 14, 35 i 6 posto za oglase, za TikTok i Shorts su to zaokruženi podaci iz uputstava za autore), pa ih provjeri na svom telefonu.
* **Sinkronizacija sa zvukom**: nakon prepoznavanja titlovi se poravnaju prema stvarnom zvuku (pomak cijelog niza i pomjeranje granica na početke i krajeve govora). Dugmad "Poravnaj sa zvukom" i "Svi ranije/kasnije (0,1 s)" ostaju za ručni ispravak.
* **Redoslijed nije obavezan**: izvoz je moguć prije prepoznavanja i prevoda, a oba se mogu isključiti u prvom izboru.
* **Popravi upozorenja** mijenja samo vremena titlova (preklapanja, prekratki i prebrzi), nikad tekst.
* **Priprema** (dugme u zaglavlju) vodi kroz besplatne ključeve za Groq i Gemini i odmah provjerava rade li.
* **Izvoz** radi u pregledniku (WebCodecs i mp4-muxer), bez slanja videa bilo kuda.

Više u [docs/ARHITEKTURA.md](docs/ARHITEKTURA.md).

## Pokretanje na računaru

Potrebni su Node.js 22 ili noviji.

```
npm install
npm run dev
```

Stranica se otvara na `http://localhost:8787`. Veza AI (Cloudflare Workers AI) se i kod lokalnog pokretanja obraća Cloudflareu, pa može tražiti prijavu (`npx wrangler login`). Bez toga stranica radi s motorom na računaru.

## Objava na Cloudflareu preko GitHuba

1. Postavi ovaj repozitorij na GitHub.
2. U Cloudflareu: Workers & Pages, Create application, GitHub (prvi put treba odobriti Cloudflareovu GitHub aplikaciju), izaberi repozitorij, Save and Deploy.
3. Ime Workera mora biti isto kao `name` u `wrangler.jsonc`, a to je `subtitle-studio`. Ako se ne poklapaju, izgradnja se prekida s greškom.
4. Build command ostavi prazno, Deploy command ostavi zadano (`npx wrangler deploy`).
5. Od tada svaki `git push` na glavnu granu objavljuje novu verziju.

Veza za Workers AI se dodaje sama iz `wrangler.jsonc` (`ai.binding`), ručno se ništa ne podešava.

Ručna objava bez GitHuba: `npm run deploy`.

## Besplatne granice

Cloudflare Workers AI daje 10.000 neurona dnevno besplatno (oko 214 minuta zvuka, dijeli se među svim korisnicima stranice), a brojač se vraća u ponoć po UTC. Izvor: https://developers.cloudflare.com/workers-ai/platform/pricing/. Kad se potroši, aplikacija sama prelazi na sljedeći motor.

## Struktura

```
public/            ono što stiže u preglednik
  index.html
  css/styles.css
  js/              app.js (sučelje), core.js (titlovi, tekst), asr.js (izbor motora),
                   finder.js (pronalazak klipova po zvuku), clipper.js (pametno klipovanje),
                   captions.js (upozorenja o brzini čitanja, popravak vremena, traži i zamijeni, pomjeranje titla),
                   scene.js (okvir: format, pozadina, video okvir, tekstovi; čiste funkcije),
                   wave.js (valni oblik zvuka na vremenskoj liniji),
                   render.js (izvoz), translate.js,
                   i18n.js (tekstovi), whisper-worker.js (model na računaru)
  js/ui/           modal.js (prozor za pitanja), numfield.js (polja umjesto klizača), tour.js (obilazak),
                   player.js (plejer aplikacije), colors.js (polja boja), fontpick.js (izbor fonta)
  js/panels/       zvuk, izrez, efekti, animacije naslova, elementi, jezici, AI kartica, fxtrack.js (red Efekti na liniji)
  fonts/, css/fonts.css  fontovi za titlove i naslove (SIL OFL 1.1, licence u fonts/licenses)
  js/features/     projects.js, cuts.js, usage.js, audioread.js (zvuk dio po dio), audiofx.js (obrada zvuka i muzika),
                   cloud.js (projekti na serveru), lanes.js (redovi vremenske linije)
  js/vendor/       mp4-muxer (MIT) i mediabunny (MPL-2.0), licence u istoj mapi
  _headers         sigurnosna zaglavlja za stranicu (CSP i druga)
worker/index.js    Worker: /api/health, /api/asr, /api/hf/*
wrangler.jsonc     podešavanje za Cloudflare
tests/             testovi
docs/              ARHITEKTURA.md (kako radi), DIZAJN.md (pravila izgleda)
```

## Testovi

```
npm test          provjere logike i Workera, bez ikakvih paketa
npm run test:ui   provjere sučelja u pregledniku (potrebni Python, Playwright i Google Chrome)
```

Provjere logike se pokreću i na GitHubu pri svakom `push`.

## Granice i napomene

* Dužina: snimak do oko 3 sata, jedan klip do 30 minuta (duži klip se može izvesti, ali aplikacija prvo pita). To su procjene iz potrošnje memorije, ne mjerenja.

* Aplikacija ne preuzima videe s TikToka, Instagrama ni YouTubea. Obrađuj samo snimke koje imaš pravo koristiti.
* Za prepoznavanje se šalje samo zvuk (Cloudflare ili Groq), za prevod i ispravak samo tekst titlova. Prepoznavanje i prevod mogu griješiti, tekst uvijek provjeri prije objave.
* Ključevi koje korisnik unese ostaju u njegovom pregledniku i ne prolaze kroz Worker. U Postavkama se može uključiti da se ne pamte trajno, nego samo dok je kartica otvorena. Gemini ključ se šalje u zaglavlju, ne u adresi.
* Tekst koji korisnik upiše (naslovi, titlovi, imena predložaka) uvijek se prikazuje kao običan tekst. Pohranjeni projekti i predlošci se pri učitavanju provjeravaju (`scene.js`: `cleanScene`).
* `public/_headers` postavlja strogu politiku sadržaja (CSP): stranica smije pozivati samo usluge koje koristi (Groq, Gemini, prevodioci, jsDelivr, Hugging Face, `*.workers.dev`) i izvoditi samo vlastite skripte. Ako svoj ASR ili HF Worker postaviš na drugu adresu, dodaj je u `connect-src` u tom fajlu. Ako nešto stane raditi poslije izmjene, otvori konzolu preglednika, potraži "Content-Security-Policy" i dodaj adresu koju navodi. Privremeno se politika isključuje brisanjem tog fajla.
* Cloudflare primjenjuje `_headers` samo na statičke datoteke. Odgovori Workera (`/api/...`) dobijaju zaglavlja iz koda u `worker/index.js`.
* Ime na adresi: adresa oblika `subtitle-studio.<ime-računa>.workers.dev` sadrži ime Cloudflare računa. Mijenja se u Cloudflareu: Workers & Pages, pa Change pored "Your subdomain" (izvor: https://developers.cloudflare.com/workers/configuration/routing/workers-dev/). Promjena važi za cijeli račun, odnosno za sve Workere. Dokumentacija ne kaže šta biva sa starom adresom, pa računaj da prestaje raditi i javi novu onima koji je imaju. Ako si u Postavkama ručno upisao adrese ASR i HF Workera, upiši nove poslije promjene. Ime vlasnika se vidi i na GitHubu (ime korisnika i ime u commitovima). Potpuno ime na adresi nestaje tek s vlastitom domenom.
* API u Workeru prihvata samo pozive sa stranice iste adrese. To ne zaustavlja program van preglednika koji lažira zaglavlje, pa je dnevna besplatna količina zajednička i može se potrošiti.

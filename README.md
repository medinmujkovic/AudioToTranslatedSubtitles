# Subtitle Studio

Titlovi za kratke video snimke, sve u pregledniku. Prevučeš snimak, aplikacija prepozna govor (Whisper), prevede ga, ti urediš tekst i vrijeme, a izvoz je MP4 s ugrađenim titlovima. Video ne napušta tvoj računar.

## Kako radi

* **Prepoznavanje govora** ima tri motora. Zadano ih program sam bira i redom isprobava: Groq (samo ako uneseš vlastiti besplatni ključ), zatim Cloudflare Workers AI, a na kraju model na tvom računaru (Whisper u pregledniku). Ako jedan zataji ili potroši dnevnu besplatnu količinu, preuzima sljedeći. U Postavkama se može izabrati i jedan određeni motor.
* **Ispravak teksta** (nije obavezan) radi Gemini s vlastitim besplatnim ključem. Ispravak ne smije mijenjati smisao: preveliki prepravci se odbacuju, a original se može vratiti jednim dugmetom.
* **Prevod** ide kroz ugrađeni prevodilac preglednika (ako postoji), Google, MyMemory ili Gemini.
* **Dugi snimci** (preko 8 minuta) otvaraju spisak prijedloga klipova. Običan prijedlog traži žive dijelove po zvuku. **Pametno klipovanje** nakon toga prepozna govor samo u tim dijelovima, pomakne granice na početak i kraj rečenice, a uz Gemini ključ klipove ocijeni i imenuje. Prepoznate riječi se pamte, pa otvaranje klipa odmah daje titlove.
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
                   captions.js (upozorenja o brzini čitanja, traži i zamijeni, pomjeranje titla),
                   wave.js (valni oblik zvuka na vremenskoj liniji),
                   render.js (izvoz), translate.js,
                   i18n.js (tekstovi), whisper-worker.js (model na računaru)
  js/vendor/       mp4-muxer (MIT licenca u istoj mapi)
worker/index.js    Worker: /api/health, /api/asr, /api/hf/*
wrangler.jsonc     podešavanje za Cloudflare
tests/             testovi
docs/              dokumentacija
```

## Testovi

```
npm test          provjere logike i Workera, bez ikakvih paketa
npm run test:ui   provjere sučelja u pregledniku (potrebni Python, Playwright i Google Chrome)
```

Provjere logike se pokreću i na GitHubu pri svakom `push`.

## Granice i napomene

* Aplikacija ne preuzima videe s TikToka, Instagrama ni YouTubea. Obrađuj samo snimke koje imaš pravo koristiti.
* Za prepoznavanje se šalje samo zvuk (Cloudflare ili Groq), za prevod i ispravak samo tekst titlova. Prepoznavanje i prevod mogu griješiti, tekst uvijek provjeri prije objave.
* Ključevi koje korisnik unese ostaju u njegovom pregledniku i ne prolaze kroz Worker.
* API u Workeru prihvata samo pozive sa stranice iste adrese. To ne zaustavlja program van preglednika koji lažira zaglavlje, pa je dnevna besplatna količina zajednička i može se potrošiti.

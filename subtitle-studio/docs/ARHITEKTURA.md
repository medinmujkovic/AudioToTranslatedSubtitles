# Arhitektura

## Tok jedne snimke

1. Preglednik učita video, izvuče zvuk (16 kHz, mono) i dijeli ga na dijelove.
2. `asr.js` odredi redoslijed motora, `app.js` ih redom isprobava (`listen`).
3. Riječi s vremenima postaju titlovi (`core.js`: `wordsToSegs`), pa se filtriraju izmišljene riječi u tišini i ponavljanja (`dropSilentWords`, `collapseRepeats`).
4. Neobavezno: Gemini ispravlja tekst, a odbacuje prepravke koji se previše razlikuju od originala (`applyFixes`, prag 0,55).
5. Prevod (`translate.js`), uređivanje, izvoz (`render.js`).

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

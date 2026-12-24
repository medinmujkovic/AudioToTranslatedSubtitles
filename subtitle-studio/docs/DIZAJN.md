# Dizajn

Jedan dokument o tome zašto sučelje izgleda ovako i kako se mijenja a da ostane složno. Izvor vrijednosti je `public/css/styles.css` (varijable na vrhu).

## Pet pravila

1. **Jedna glavna radnja po prikazu.** Samo jedno dugme je svijetlo ispunjeno (`.primary`): u uređivanju "Izvezi", u pregledu klipova "Po pauzama i rečenicama (preporučeno)", u prozorčiću "Gotovo" ili "Zatvori". Sve ostalo je tiho. Na početku su tri jednake kartice (cijeli snimak, dio, klipovi) jer je to pravi izbor, a ne korak naprijed.
2. **Boja znači nešto.** Ista boja uvijek označava istu stvar: plava Video, ljubičasta Pozadina, ružičasta Tekst, tirkizna Titlovi. Ista boja je tačkica uz naslov odjeljka u kartici Okvir i okvir sloja na slici (video puna plava linija, tekst isprekidana ružičasta). Na vremenskoj liniji titlovi su tirkizni, zaklone plave, tekstovi ružičasti. Upozorenje je žuto, greška crvena, uspjeh zeleno, i ništa drugo se ne boji tim bojama.
3. **Ploča prati izbor.** Ono što je izabrano na slici (video, tekst) određuje šta pokazuju svojstva s desne strane. Ne traži se da korisnik pamti gdje se šta nalazi.
4. **Prvo povuci, broj tek na zahtjev.** Sve što ima smisla raditi mišem radi se mišem: pomjeranje i veličina videa, tekst, rubovi titla i isječak na vremenskoj liniji. Klizači i brojevi su ispod, za preciznost. Vodilice se hvataju na sredinu slike. Isti način vrijedi za sve predmete, kao u uobičajenim alatima za video: povuci predmet da ga pomjeriš, uglovi mijenjaju veličinu, na vremenskoj liniji rubovi bloka mijenjaju početak i kraj, dvostruki klik vraća zadano, Delete briše, Ctrl+Z poništava. Novi način rada se ne uvodi tamo gdje već postoji uobičajen.
5. **Objašnjenje stoji iza pitanja.** Kratak tekst uz kontrolu govori šta radi, a duže objašnjenje ide u uputstvo (dugme "Uputstvo") i u "Pripremu". Sučelje se ne puni tekstom.

## Vrijednosti

| Uloga | Varijabla | Vrijednost |
|---|---|---|
| Pozadina stranice | `--bg` | `#0e1117` |
| Ploče | `--pan`, `--pan2`, `--raised` | `#141824`, `#1a1f2e`, `#212738` |
| Polja za unos | `--field` | `#0b0e14` |
| Linije | `--line`, `--line2` | `#2a3042`, `#3b4560` |
| Tekst | glavni, drugi, treći | `#f1f3f9`, `#b4bccf`, `#8f98ae` |
| Glavna radnja | `--ac` na `--on-ac` | `#f1f3f9` na `#0e1117` |
| Slojevi | `--lv`, `--lp`, `--lt`, `--lc` | `#4da3ff`, `#a78bfa`, `#f472b6`, `#2dd4bf` |
| Stanja | `--warn`, `--bad`, `--ok` | `#fbbf24`, `#f87171`, `#4ade80` |

Kontrast je izračunat formulom iz WCAG 2.1 (https://www.w3.org/TR/WCAG21/#contrast-minimum) na najsvjetlijoj ploči (`--raised`): glavni tekst 13,4:1, drugi 7,8:1, treći (najtiši) 5,2:1, a boje slojeva i stanja najmanje 6,4:1 na `--pan`. Granica za običan tekst je 4,5:1. Brojke su izračunate iz vrijednosti u tabeli, nisu mjerene na ekranu ni na različitim uređajima.

## Kako dodati novu kontrolu

* Uzmi postojeću komponentu (`.seg`, `.chip`, `.mini`, `.acc`) umjesto nove.
* Boju sloja uzmi iz varijable, ne upisuj heksadecimalnu vrijednost.
* Tekst ide u `i18n.js` (bosanski i engleski zajedno), nikad u HTML ili JavaScript.
* Ako kontrola mijenja titlove ili scenu, mora proći kroz `snap()` da bi Ctrl+Z radio.
* Tekst koji unese korisnik postavlja se samo kao `textContent`, nikad kao `innerHTML`.

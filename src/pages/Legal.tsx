// Terms of use and privacy policy, in Bosnian and English. They describe what the code actually does (see docs/ARCHITECTURE.md).
// Before a public launch they should be read by a lawyer, and BRAND.operator and BRAND.contact filled in (src/brand.ts).
import { Link } from "react-router-dom";
import { usePrefs } from "../lib/prefs";
import { BRAND } from "../brand";

type Sec = [string, string[]];
const UPDATED = "25. 12. 2026.";
const contact = (bs: boolean) => BRAND.contact || (bs ? "preko stranice projekta na GitHubu (Issues)" : "through the project's GitHub page (Issues)");

const PRIVACY = (bs: boolean): Sec[] => bs ? [
  ["Ukratko", ["Video ne napušta tvoj računar. Projekti na računu su šifrovani u tvom pregledniku, pa ih ni mi ne možemo pročitati. Ne koristimo kolačiće za praćenje ni reklame."]],
  ["Ko obrađuje podatke", [`Uslugu ${BRAND.name} vodi ${BRAND.operator}. Kontakt: ${contact(true)}.`]],
  ["Koje podatke čuvamo", [
    "Račun: e-mail adresu, datum registracije i zadnje prijave, paket i limite.",
    "Lozinku ne čuvamo i ne primamo. Preglednik od lozinke izvodi dokaz za prijavu, a mi čuvamo samo njegov SHA-256 otisak.",
    "Projekte (titlove, izgled, postavke) samo ako si prijavljen, i to šifrovane ključem koji postoji samo kod tebe. Na serveru su nečitljivi.",
    "Potrošnju: koliko sekundi prepoznavanja govora je iskorišteno po danu. Za goste bez računa to se broji uz otisak mrežne adrese, ne uz samu adresu.",
    "Kolačić sesije (ss_session), neophodan za prijavu. Drugih kolačića nema.",
  ]],
  ["Šta se šalje drugim servisima", [
    "Prepoznavanje govora na serveru: dijelovi zvuka idu na Cloudflare Workers AI radi obrade i ne čuvamo ih.",
    "Ako uneseš vlastiti Groq ili Gemini ključ, zvuk ili tekst ide direktno iz tvog preglednika tim servisima, po njihovim uslovima.",
    "DeepL, Pexels i Freesound ne primaju pozive direktno iz preglednika, pa zahtjev s tvojim ključem prolazi kroz naš server do njih. Ni ključ ni sadržaj se pritom ne čuvaju.",
    "Prevod: tekst titlova ide izabranom prevodiocu (Google Translate, MyMemory ili Gemini).",
    "Prepoznavanje na računaru ne šalje ništa: model radi u tvom pregledniku.",
  ]],
  ["Zašto i na osnovu čega", ["Podatke računa obrađujemo da bismo pružili uslugu koju si zatražio (ugovor). Potrošnju i zaštitu od zloupotrebe (ograničenje pokušaja prijave, dnevni limiti) obrađujemo na osnovu legitimnog interesa da usluga ostane besplatna i dostupna svima."]],
  ["Koliko dugo", ["Račun i projekti ostaju dok ih ne obrišeš. Brisanje računa odmah briše i sve projekte na serveru. Dnevna potrošnja se briše nakon 90 dana."]],
  ["Tvoja prava", [
    "Imaš pravo na pristup, ispravku i brisanje svojih podataka, na ograničenje obrade i na prigovor.",
    "Račun možeš sam obrisati u postavkama računa. Projekti na tvom računaru su tvoji i ostaju kod tebe.",
    "Možeš podnijeti prigovor nadležnom tijelu za zaštitu ličnih podataka (u Bosni i Hercegovini to je Agencija za zaštitu ličnih podataka).",
  ]],
  ["Sigurnost", ["Veza je šifrovana (HTTPS). Projekti se šifruju algoritmom AES-256-GCM u pregledniku prije slanja. Ako izgubiš i lozinku i ključ za oporavak, projekte na serveru niko ne može vratiti."]],
  ["Djeca", ["Usluga nije namijenjena osobama mlađim od 16 godina bez saglasnosti roditelja."]],
  ["Izmjene", [`O važnim izmjenama obavijestit ćemo na ovoj stranici. Zadnja izmjena: ${UPDATED}`]],
] : [
  ["In short", ["The video never leaves your computer. Projects in your account are encrypted in your browser, so not even we can read them. There are no tracking or advertising cookies."]],
  ["Who processes the data", [`${BRAND.name} is run by ${BRAND.operator}. Contact: ${contact(false)}.`]],
  ["What we keep", [
    "Account: your e-mail address, the dates of registration and last sign-in, your plan and limits.",
    "We never receive or keep your password. Your browser derives a sign-in proof from it, and we keep only its SHA-256 hash.",
    "Projects (captions, look, settings) only when you are signed in, encrypted with a key that only you have. On the server they are unreadable.",
    "Usage: how many seconds of speech recognition were used each day. For guests without an account this is counted against a hash of the network address, not the address itself.",
    "A session cookie (ss_session), needed for signing in. There are no other cookies.",
  ]],
  ["What goes to other services", [
    "Speech recognition on the server: pieces of sound go to Cloudflare Workers AI for processing; we do not keep them.",
    "If you enter your own Groq or Gemini key, sound or text goes straight from your browser to those services, under their terms.",
    "DeepL, Pexels and Freesound do not take calls straight from a browser, so a request with your key passes through our server to them. Neither the key nor the content is stored on the way.",
    "Translation: caption text goes to the translator you chose (Google Translate, MyMemory or Gemini).",
    "Recognition on the computer sends nothing: the model runs in your browser.",
  ]],
  ["Why, and on what basis", ["We process account data to provide the service you asked for (contract). We process usage and abuse protection (sign-in attempt limits, daily limits) on the basis of our legitimate interest in keeping the service free and available to everyone."]],
  ["How long", ["Your account and projects stay until you delete them. Deleting the account deletes every project on the server at once. Daily usage is deleted after 90 days."]],
  ["Your rights", [
    "You have the right to access, correct and delete your data, to restrict processing and to object.",
    "You can delete your account yourself in the account settings. Projects on your computer are yours and stay with you.",
    "You can complain to the data protection authority (in Bosnia and Herzegovina, the Personal Data Protection Agency).",
  ]],
  ["Security", ["The connection is encrypted (HTTPS). Projects are encrypted with AES-256-GCM in the browser before they are sent. If you lose both your password and your recovery key, nobody can restore the projects on the server."]],
  ["Children", ["The service is not meant for people under 16 without a parent's consent."]],
  ["Changes", [`We announce important changes on this page. Last change: ${UPDATED}`]],
];

const TERMS = (bs: boolean): Sec[] => bs ? [
  ["Usluga", [`${BRAND.name} je alat za titlove, klipove i uređivanje videa koji radi u pregledniku. Osnovna upotreba je besplatna, uz dnevne limite prikazane u aplikaciji. Limiti se mogu mijenjati.`]],
  ["Račun", [
    "Za račun su potrebni ispravan e-mail i lozinka. Odgovoran si za čuvanje lozinke i ključa za oporavak.",
    "Zbog šifrovanja ne možemo vratiti projekte ako izgubiš i lozinku i ključ za oporavak.",
  ]],
  ["Tvoj sadržaj", [
    "Video, zvuk i tekst koje uređuješ ostaju tvoji. Moraš imati pravo da ih koristiš, uključujući muziku, slike i snimke drugih ljudi.",
    "Ne smiješ koristiti uslugu za nezakonit sadržaj, za kršenje tuđih autorskih prava ili privatnosti, niti za uznemiravanje.",
  ]],
  ["Pravilna upotreba", ["Zabranjeno je zaobilaženje limita, automatsko masovno slanje zahtjeva, napadi na servis i pokušaji pristupa tuđim računima. Račun koji krši ova pravila može biti blokiran."]],
  ["Drugi servisi", ["Neke funkcije koriste servise trećih strana (Cloudflare, Groq, Google, MyMemory, Hugging Face, DeepL, Pexels, Freesound, MediaPipe). Za njih vrijede i njihovi uslovi, a za preuzete snimke, slike i zvukove licence tih servisa."]],
  ["Bez garancije", ["Usluga se pruža \"kakva jeste\". Trudimo se da radi pouzdano, ali ne garantujemo da će uvijek biti dostupna ni da će prepoznavanje govora i prevod biti bez grešaka. Provjeri titlove prije objave."]],
  ["Odgovornost", ["U mjeri koju zakon dozvoljava, ne odgovaramo za indirektnu štetu, gubitak podataka ili dobiti nastale korištenjem besplatne usluge. Čuvaj kopije važnih projekata."]],
  ["Plaćeni paket", ["Pro paket, kad bude ponuđen, imat će svoju cijenu i uslove prikazane prije kupovine."]],
  ["Prestanak", ["Račun možeš obrisati u bilo kom trenutku. Možemo ugasiti uslugu uz razumnu najavu na ovoj stranici."]],
  ["Pravo i izmjene", [`Na ove uslove primjenjuje se pravo Bosne i Hercegovine. Izmjene objavljujemo ovdje. Zadnja izmjena: ${UPDATED} Kontakt: ${contact(true)}.`]],
] : [
  ["The service", [`${BRAND.name} is a browser tool for captions, clips and video editing. Basic use is free, with the daily limits shown in the app. The limits may change.`]],
  ["Your account", [
    "An account needs a valid e-mail and a password. You are responsible for keeping your password and recovery key safe.",
    "Because of the encryption we cannot restore your projects if you lose both your password and your recovery key.",
  ]],
  ["Your content", [
    "The video, sound and text you edit stay yours. You must have the right to use them, including music, pictures and recordings of other people.",
    "You may not use the service for unlawful content, to infringe other people's copyright or privacy, or to harass anyone.",
  ]],
  ["Fair use", ["Getting around the limits, sending requests in bulk by machine, attacking the service and trying to reach other people's accounts are not allowed. An account that breaks these rules may be blocked."]],
  ["Other services", ["Some features use third-party services (Cloudflare, Groq, Google, MyMemory, Hugging Face, DeepL, Pexels, Freesound, MediaPipe). Their terms apply too, and for downloaded videos, photos and sounds the licences of those services."]],
  ["No warranty", ["The service is provided \"as is\". We work to keep it reliable, but we do not guarantee that it is always available or that speech recognition and translation are free of mistakes. Check captions before publishing."]],
  ["Liability", ["As far as the law allows, we are not liable for indirect damage, loss of data or profit from using the free service. Keep copies of important projects."]],
  ["Paid plan", ["The Pro plan, once offered, will have its own price and terms shown before purchase."]],
  ["Ending", ["You can delete your account at any time. We may shut the service down with reasonable notice on this page."]],
  ["Law and changes", [`These terms are governed by the law of Bosnia and Herzegovina. Changes are published here. Last change: ${UPDATED} Contact: ${contact(false)}.`]],
];

export default function Legal({ kind }: { kind: "terms" | "privacy" }) {
  const { t, lang } = usePrefs(), bs = lang !== "en", secs = (kind === "terms" ? TERMS : PRIVACY)(bs);
  return (
    <article className="legal card rise">
      <p className="mu small">{BRAND.name}</p>
      <h1>{t(kind)}</h1>
      <nav className="legal-toc">{secs.map(([h], i) => <a key={i} href={"#s" + i}>{h}</a>)}</nav>
      {secs.map(([h, ps], i) => <section key={i} id={"s" + i}><h2>{h}</h2>{ps.length > 1 ? <ul>{ps.map((p, j) => <li key={j}>{p}</li>)}</ul> : <p>{ps[0]}</p>}</section>)}
      <p className="mu small"><Link to={kind === "terms" ? "/privacy" : "/terms"}>{t(kind === "terms" ? "privacy" : "terms")} →</Link></p>
    </article>
  );
}

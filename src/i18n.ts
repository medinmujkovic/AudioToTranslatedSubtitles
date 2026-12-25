// Interface texts in Bosnian and English. Keys are grouped by screen. {0}, {1} are filled in by t(key, a, b).
export type Lang = "bs" | "en";
type Dict = Record<string, [string, string]>;

export const D: Dict = {
  // header and footer
  navHome: ["Početna", "Home"], navProjects: ["Projekti", "Projects"], navEditor: ["Uređivač", "Editor"], navAdmin: ["Admin", "Admin"],
  signIn: ["Prijava", "Sign in"], account: ["Račun", "Account"], usageChip: ["{0} od {1} min danas", "{0} of {1} min today"],
  terms: ["Uslovi korištenja", "Terms of use"], privacy: ["Politika privatnosti", "Privacy policy"], version: ["Verzija {0}", "Version {0}"],
  langName: ["Jezik aplikacije", "App language"],
  // home
  heroT: ["Od snimka do klipa s titlovima", "From recording to captioned clip"],
  heroD: ["Prevuci video, a aplikacija prepozna govor, predloži najbolje dijelove i prevede titlove. Video ostaje na tvom računaru.", "Drop a video: the app recognises the speech, suggests the best parts and translates the captions. The video stays on your computer."],
  dropT: ["Prevuci video ovdje", "Drop a video here"], dropD: ["ili klikni da izabereš fajl (snimci do oko 3 sata)", "or click to choose a file (recordings up to about 3 hours)"],
  dropHot: ["Pusti fajl", "Drop the file"],
  wholeT: ["Uredi cijeli snimak", "Edit the whole recording"], wholeD: ["Za snimke do nekoliko minuta", "For recordings of a few minutes"],
  clipsT: ["Napravi klipove", "Make clips"], clipsD: ["Aplikacija predloži najbolje dijelove dugog snimka", "The app suggests the best parts of a long recording"],
  recent: ["Nedavni projekti", "Recent projects"], seeAll: ["Svi projekti", "All projects"], noRecent: ["Još nema projekata. Prevuci prvi video.", "No projects yet. Drop your first video."],
  f1T: ["Govor u titlove", "Speech to captions"], f1D: ["Prepoznaje govor na skoro 100 jezika, s vremenom svake riječi. Video možete rezati i kroz tekst govora.", "Recognises speech in almost 100 languages, timed word by word. You can also cut the video by editing its text."],
  f2T: ["Prevod na bilo koji jezik", "Translation into any language"], f2D: ["Titlovi na jednom ili više jezika, besplatno ili s vašim DeepL i Gemini ključem.", "Captions in one or more languages, free or with your own DeepL and Gemini key."],
  f3T: ["Više klipova odjednom", "Many clips at once"], f3D: ["Označite najbolje dijelove i izvezite sve klipove s titlovima u jednom koraku, za TikTok, Reels i Shorts.", "Mark the best parts and export every clip with captions in one step, for TikTok, Reels and Shorts."],
  guestUse: ["Bez računa: {0} min prepoznavanja govora dnevno na serveru. S besplatnim računom: {1} min, projekti na serveru i rad na više računara.", "Without an account: {0} min of server speech recognition a day. With a free account: {1} min, projects on the server and work on several computers."],
  makeAccount: ["Napravi besplatan račun", "Create a free account"],
  todayUse: ["Danas iskorišteno", "Used today"], useMin: ["{0} od {1} min", "{0} of {1} min"],
  useMore: ["Kad potrošiš minute, radi tvoj besplatni Groq ili Gemini ključ, ili prepoznavanje na računaru (bez ograničenja).", "When the minutes run out, your free Groq or Gemini key works, or recognition on the computer (no limit)."],
  // projects
  newFromFiles: ["Novi projekat", "New project"], space: ["Zauzeto {0} od {1}", "{0} of {1} used"], otherPc: ["s drugog računara", "from another computer"], classic: ["klasični uređivač", "classic editor"],
  classicProjects: ["Projekti klasičnog uređivača", "Classic editor projects"], classicProjectsD: ["Stari projekti otvaraju se u klasičnom uređivaču, s istim videom s računara.", "Older projects open in the classic editor, with the same video from the computer."],
  classicEditor: ["Klasični uređivač", "Classic editor"], onAccountShort: ["Na računu", "In the account"], onAccountD: ["Kopija je šifrovana na vašem računu i otvara se na drugom računaru", "An encrypted copy is in your account and opens on another computer"],
  toAccountShort: ["Sačuvaj na račun", "Save to account"], toAccountD: ["Šifrovana kopija na računu, da projekat otvorite i na drugom računaru (bez video fajlova)", "An encrypted copy in the account, to open the project on another computer too (without the video files)"], problem: ["Problem: {0}", "Problem: {0}"],
  projT: ["Projekti", "Projects"], projD: ["Projekti se čuvaju u ovom pregledniku zajedno sa svojim fajlovima, pa se otvaraju odmah. Prijavljeni ih mogu sačuvati i na računu, šifrovane.", "Projects are kept in this browser together with their files, so they open at once. When signed in, they can also be kept in the account, encrypted."],
  onDevice: ["Na ovom računaru", "On this computer"], onAccount: ["Na tvom računu", "In your account"], encrypted: ["šifrovano", "encrypted"],
  noLocal: ["Na ovom računaru još nema projekata.", "No projects on this computer yet."], noCloud: ["Na računu još nema projekata. Uključi automatsko čuvanje ili sačuvaj projekt ručno.", "No projects in your account yet. Turn on automatic saving or save a project by hand."],
  open: ["Otvori", "Open"], toAccount: ["Na račun", "To account"], del: ["Obriši", "Delete"], search: ["Traži projekte", "Search projects"],
  pickVideo: ["Izaberi video za \"{0}\". Titlovi i izgled vraćaju se sami.", "Choose the video for \"{0}\". Captions and look come back by themselves."],
  delLocalQ: ["Obrisati projekt \"{0}\" s ovog računara? Ovo se ne može vratiti.", "Delete the project \"{0}\" from this computer? This cannot be undone."],
  delCloudQ: ["Obrisati projekt \"{0}\" s računa? Ovo se ne može vratiti.", "Delete the project \"{0}\" from your account? This cannot be undone."],
  savedToAcc: ["Sačuvano na račun", "Saved to your account"], limitHit: ["Tvoj paket dozvoljava {0} projekata na računu.", "Your plan allows {0} projects in your account."],
  signInSync: ["Prijavi se da projekti budu i na računu, šifrovani, i na svakom računaru.", "Sign in to keep projects in your account too, encrypted, on every computer."],
  autoSave: ["Svaki sačuvani projekt automatski ide na račun", "Every saved project goes to the account automatically"],
  captions: ["titlova", "captions"], unknown: ["bez naziva", "untitled"],
  // editor frame
  edLoading: ["Uređivač se otvara…", "The editor is opening…"],
  // auth
  loginT: ["Dobro došao nazad", "Welcome back"], loginD: ["Prijavi se da nastaviš sa svojim projektima.", "Sign in to continue with your projects."],
  regT: ["Napravi besplatan račun", "Create a free account"], regD: ["Projekti se šifruju na tvom računaru. Ni administrator ih ne može pročitati.", "Projects are encrypted on your computer. Not even the administrator can read them."],
  email: ["E-mail", "E-mail"], password: ["Lozinka", "Password"], password2: ["Ponovi lozinku", "Repeat the password"], pwHint: ["Najmanje 10 znakova. Duža rečenica je najbolja lozinka.", "At least 10 characters. A longer sentence makes the best password."],
  doLogin: ["Prijavi se", "Sign in"], doRegister: ["Napravi račun", "Create account"], toRegister: ["Nemaš račun? Napravi ga", "No account? Create one"], toLogin: ["Već imaš račun? Prijavi se", "Have an account? Sign in"],
  forgot: ["Zaboravljena lozinka?", "Forgot the password?"], working: ["Šifrujem…", "Encrypting…"],
  agree: ["Slažem se s {0} i {1}.", "I agree to the {0} and the {1}."], agreeTerms: ["uslovima korištenja", "terms of use"], agreePrivacy: ["politikom privatnosti", "privacy policy"],
  recT: ["Tvoj ključ za oporavak", "Your recovery key"], recD: ["Ako zaboraviš lozinku, ovaj ključ je jedini način da vratiš svoje projekte. Zapiši ga ili sačuvaj na sigurno mjesto. Više ga nećemo prikazati.", "If you forget your password, this key is the only way to get your projects back. Write it down or keep it somewhere safe. We will not show it again."],
  copy: ["Kopiraj", "Copy"], copied: ["Kopirano", "Copied"], download: ["Preuzmi kao fajl", "Download as a file"], recSaved: ["Sačuvao sam ključ za oporavak", "I have saved the recovery key"], cont: ["Nastavi", "Continue"],
  forgotT: ["Nova lozinka", "A new password"], forgotD: ["Upiši e-mail i ključ za oporavak koji si dobio pri registraciji. Projekti ostaju čitljivi.", "Enter your e-mail and the recovery key you got when you registered. Your projects stay readable."],
  recKey: ["Ključ za oporavak", "Recovery key"], newPw: ["Nova lozinka", "New password"], setPw: ["Postavi novu lozinku", "Set the new password"],
  eWrong: ["E-mail ili lozinka nisu tačni.", "The e-mail or the password is wrong."], eExists: ["Račun s ovim e-mailom već postoji.", "An account with this e-mail already exists."],
  eSlow: ["Previše pokušaja. Pokušaj ponovo za 15 minuta.", "Too many tries. Try again in 15 minutes."], eClosed: ["Registracija je trenutno zatvorena.", "Registration is closed right now."],
  eShort: ["Lozinka mora imati najmanje 10 znakova.", "The password needs at least 10 characters."], eMatch: ["Lozinke nisu iste.", "The passwords do not match."],
  eEmail: ["Upiši ispravan e-mail.", "Enter a valid e-mail."], eKey: ["Ključ za oporavak ima 24 znaka (npr. ABCD-EFGH-…).", "The recovery key has 24 characters (e.g. ABCD-EFGH-…)."],
  eAgree: ["Potrebna je saglasnost s uslovima.", "Agreement with the terms is needed."], eBlocked: ["Ovaj račun je blokiran.", "This account is blocked."],
  eNoAcc: ["Računi nisu uključeni na ovom serveru.", "Accounts are not set up on this server."], eNet: ["Nema veze sa serverom. Pokušaj ponovo.", "No connection to the server. Try again."],
  unlockT: ["Otključaj projekte", "Unlock your projects"], unlockD: ["Ovaj preglednik ne čuva ključ tvojih projekata. Upiši lozinku da ih otključaš.", "This browser does not keep your projects' key. Enter your password to unlock them."], unlock: ["Otključaj", "Unlock"],
  // account
  accT: ["Račun i postavke", "Account and settings"], look: ["Izgled", "Look"], lookA: ["Studio", "Studio"], lookB: ["Kreativni", "Creative"], lookC: ["Čisti", "Clean"],
  lookAD: ["Mirno, profesionalno, plavi akcenti", "Calm and professional, blue accents"], lookBD: ["Živo, ljubičasto-roza, zaobljeno", "Lively, violet and pink, rounded"], lookCD: ["Svijetlo i pregledno, teal akcenti", "Bright and clear, teal accents"],
  mode: ["Način", "Mode"], modeDark: ["Tamni", "Dark"], modeLight: ["Svijetli", "Light"], modeAuto: ["Kao sistem", "Like the system"],
  plan: ["Paket", "Plan"], planFree: ["Besplatni", "Free"], planPro: ["Pro", "Pro"], planAsr: ["{0} min prepoznavanja govora dnevno", "{0} min of speech recognition a day"],
  planProj: ["do {0} projekata na računu", "up to {0} projects in the account"], planProjAll: ["neograničeno projekata na računu", "unlimited projects in the account"], planHeight: ["izvoz do {0}p", "export up to {0}p"],
  proSoon: ["Pro paket dolazi uskoro.", "The Pro plan is coming soon."],
  security: ["Sigurnost", "Security"], changePw: ["Promijeni lozinku", "Change password"], curPw: ["Trenutna lozinka", "Current password"], pwChanged: ["Lozinka je promijenjena.", "The password is changed."],
  logout: ["Odjavi se", "Sign out"], delAcc: ["Obriši račun", "Delete account"], delAccD: ["Briše račun i sve projekte na serveru. Projekti na ovom računaru ostaju.", "Deletes the account and every project on the server. Projects on this computer stay."],
  delAccQ: ["Upiši lozinku da potvrdiš brisanje računa.", "Enter your password to confirm deleting the account."], deleted: ["Račun je obrisan.", "The account is deleted."],
  storage: ["Na računu: {0} projekata, {1}", "In the account: {0} projects, {1}"],
  // admin
  admT: ["Administracija", "Administration"], admD: ["Upravljaš korisnicima i limitima. Sadržaj projekata je šifrovan i nije dostupan ni administratoru.", "You manage users and limits. Project contents are encrypted and not available even to the administrator."],
  stUsers: ["Korisnika", "Users"], stActive: ["Aktivni danas", "Active today"], stAsr: ["Govor danas (min)", "Speech today (min)"], stProj: ["Projekata na serveru", "Projects on the server"],
  users: ["Korisnici", "Users"], colEmail: ["E-mail", "E-mail"], colPlan: ["Paket", "Plan"], colToday: ["Danas", "Today"], colProj: ["Projekti", "Projects"], colSeen: ["Zadnji put", "Last seen"],
  colOwn: ["Svoj limit (min)", "Own limit (min)"], block: ["Blokiraj", "Block"], unblock: ["Odblokiraj", "Unblock"], makePro: ["Daj Pro", "Give Pro"], makeFree: ["Vrati na besplatni", "Back to free"],
  admin: ["admin", "admin"], blocked: ["blokiran", "blocked"], delUserQ: ["Obrisati korisnika {0} i sve njegove projekte na serveru?", "Delete the user {0} and all their projects on the server?"],
  plans: ["Paketi i limiti", "Plans and limits"], guestMin: ["Gosti bez računa (min dnevno)", "Guests without an account (min a day)"], asrMin: ["Govor (min dnevno)", "Speech (min a day)"], aiDay: ["AI zahtjevi dnevno", "AI requests a day"], guestAi: ["AI zahtjevi gostiju dnevno", "Guest AI requests a day"],
  maxProj: ["Projekata na računu (prazno = neograničeno)", "Projects in the account (empty = unlimited)"], maxHeight: ["Najveća visina izvoza", "Largest export height"],
  watermark: ["Vodeni žig na izvozu", "Watermark on export"], proOn: ["Pro paket se nudi korisnicima", "The Pro plan is offered to users"], regOpen: ["Registracija otvorena", "Registration open"],
  save: ["Sačuvaj", "Save"], savedOk: ["Sačuvano", "Saved"], never: ["nikad", "never"], close: ["Zatvori", "Close"], cancel: ["Otkaži", "Cancel"], yes: ["Da", "Yes"],
  notFound: ["Ova stranica ne postoji.", "This page does not exist."], goHome: ["Na početnu", "Go home"],
};

export function tr(lang: Lang, key: string, ...a: (string | number)[]) {
  const e = D[key]; let s = e ? e[lang === "en" ? 1 : 0] : key;
  a.forEach((x, i) => { s = s.split("{" + i + "}").join(String(x)); });
  return s;
}

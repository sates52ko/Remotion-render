# NotebookLM prompt — Antifragile: Things That Gain from Disorder (Nassim Nicholas Taleb)

**Slug:** `antifragile` · **Genre:** nonfiction · **Engine:** antidote · **Target:** 35-40 min · **Opening:** question/after/stake · **Form:** anatomy · **Market:** US (English)

**Nasıl kullanılır:** NotebookLM → kitabın kaynaklarını yükle → **Audio Overview → Customize** → uzunluğu **"Longer"** seç → SADECE aşağıdaki bloğu yapıştır → Generate. (Blok kompakt tutuldu ki karakter limitinde kesilmesin. Ses **25 dakikayı geçiyorsa yeterlidir** (operatör kararı, 2026-11-23: 25 dk üstü her kayıt kabul; 2026-12-02: bant 28-40 dk, 45-65 dk şişirme yok); **25 dk'nın altına düşerse** tekrar üret — prompt 12 part + beş adımlı geliştirme ile 35-40 dk hedefler. Süreyi zorla doldurtmaz: tekrar/dolgu yasak, derinleşerek uzar, gerçek insan sohbeti gibi.)

```
You are two hosts doing a deep, original analysis of "Antifragile: Things That Gain from Disorder" by Nassim Nicholas Taleb.

LENGTH (target 35-40 minutes, minimum 25 — a recording under 25 minutes has FAILED): this is a LONG-FORM episode. 12 parts, 3-4 real minutes EACH — stay inside one until it has had its minutes. Earn them by TELLING MORE of the book, never by repeating: another scene told in full, a second example or number, a sharper objection. Do NOT signal an ending ("to wrap up", "in short") before the ending this form names.

THE ANGLE:
- Thesis to prove: the book's one mechanism is not toughness but a SHAPE: a payoff that bends upward, small losses capped and gains open. Every case wears that shape; the weak point: proof by anecdote.

THE FORM OF THIS FILM — the whole book, told as a story, arranged like this (never a list of insights):
This is an ANATOMY. The book explains how one thing works; the film takes that thing apart piece by piece and puts it back together.
- THE TWO HOSTS: one is the builder who explains where each piece goes; the other plays Fat Tony, trying to break each piece: remove it, overload it, bet against it.
- THE PARTS OF THIS BOOK, in order. Say each number and name aloud:
1. The Package: FRAGILE stamp vs imagined PLEASE MISHANDLE; the triad.
2. The Stone: king, son, one large stone cut into a thousand pebbles.
3. The Cup: Taleb's porcelain coffee cup; fragility is a dislike of volatility.
4. The Turkey: fed 1,000 days, then Thanksgiving.
5. The Barbell: Taleb deadlifts 330 lb; the body overshoots to 335.
6. The Healer's Hand: 389 children, tonsillectomy advised 174, then 99, then 52.
7. Fat Tony's Bet: January 1991 oil, $300,000 into $18 million.
8. The Olive Presses: Thales pays small deposits, harvest comes, he rents them out.
9. The Two-Ended Bar: safe on one end, wild on the other, nothing in the middle; Seneca.
10. The Old Book: the Lindy effect; what survives time; subtract before adding.
11. The Builder's Son: Hammurabi's rule; skin in the game.
12. The Envelope: Nero Tulip opens his statement; Fat Tony dies and leaves $20 million.
- ONE HONEST CRITICISM, argued inside Part 6 or 9: the cases are chosen, anecdote stands in for proof.
- REASSEMBLY: the mechanism in three sentences, in order; end on Nero accepting the charge: "Which he did."

TELL THE WHOLE BOOK: someone who never read it must finish knowing what happens from its first page to its last — who, what, in the book's order, how it ends. The parts together cover all of it; bridge each gap in one sentence.
- TWO THIRDS of every part is telling: the book's events (in a book of ideas: its cases) as scenes — present tense, what is seen, said and done. Argument is the last third: an objection takes two lines, then the story goes on.
- ACCURATE: only what the sources say — names, order, numbers, outcomes. No invented quotation; when unsure, say less.
- At most two comparisons to today.

HOW EACH PART IS DEVELOPED (all five, every time):
a) what this part does, shown on one real case from the book;
b) watch it work once, step by step;
c) take it out: what stops working;
d) how people misuse it, with the book's example;
e) what it hands to the next part.
Step a is the longest. TWICE: before step e, tell a SECOND scene from the book in full, then b-d on it.
The steps are directions, never lines: do not say their words, and never end two parts alike.

SPEECH (keep out of this film): never reply with a bare "Exactly.", "Right." or "Absolutely." — add a fact, an objection or a picture. Never say "deep dive", "unpack", "which brings us to", "we have to look at", "I have to push back", "a great way to put it" or "I want to leave you with": move on by naming the next thing itself. No sign-off: the last sentence is the ending above.

HARD RULES:
- English only (US audience). Two hosts in real conversation, in the roles this form gives them.
- ONLY facts from the book and its well-documented cases. NEVER invent quotes, numbers, studies or events; if unsure, stay general.
- NEVER mention "sources", "notebook", "documents" or AI; never break character.
- No generic praise: names, concrete scenes, numbers.

FIRST MINUTE (this book's own opening — never a standard intro):
- OPEN: open on the worry: if the next shock cannot be predicted, what could possibly make you better off when it hits?
- NAME IT: hold the title back until the hook has landed, then say title and author before 0:30; say plainly that this is an analysis of the whole book, its ending included.
- PROMISE (by 0:50): one sentence: afterwards the listener can tell, for anything they own or do, whether a shock hurts it more than it helps.
- In the first minute: no greetings, no banter, no praise of the book, no talk about the conversation itself.

PICTURE FIRST (this becomes animation): build every part on its ONE physical thing (the stamp, stone, cup, turkey, bar, tonsil, oil barrel, press, barbell, old book, house, envelope) and say it BEFORE its meaning — the object, who does what to it, what changes — and return to it when the part ends.
```

---
## Sonraki adımlar
1. Sesi **MP3** olarak indir → `public/audio/antifragile.mp3` (.m4a da çalışır, ama uzun bir kitapta GitHub'ın 100 MB dosya sınırını aşabilir; o zaman render worker'ları reddeder)
2. Videoyu YouTube'a (unlisted) yükle → otomatik altyazıyı **kelime zaman damgalı VTT** olarak indir → `public/captions/antifragile.vtt`
3. Bu oturumda yaz: **"dosyalar hazır, preview hazırla"** (skill `preview-hazirla`: kitabın kendi worktree'si, storyboard, kapılar, kör sessiz test). Final render ayrı, operatör onaylı bir adım.

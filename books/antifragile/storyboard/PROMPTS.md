# Author prompts — antifragile (antidote, 200 beats, 5 authors)

## FIRST: the day-1 look-dev (cinema book — lib/lookdev.js)

Before any author runs: write C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\lookdev.json — 8 representative frames of THIS book (hookPoster, cutoutStage, two annotatedScene, editorialSpread, a diagram, one hero moment, the thumbnail), each {id, role, scene: <a config scene: the device fields + shotScale + lighting>, assetRequests?: [{id, prompt}]}; then

    node scripts/lookdev-preview.js --slug=antifragile --cloud

and STOP for the operator's look approval (preview-state: OPERATOR · LOOKDEV_APPROVAL). merge refuses authored chunks until the look is approved.

Run all authors in parallel, then:

    node scripts/storyboard.js merge --slug=antifragile
    node scripts/storyboard.js merge --slug=antifragile --write

### Author 1 (beats 0-41)
Follow C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\rules.md exactly (read it, the story bible and the reference it names first).
Your beats: C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\chunk-1.json (author every entry in `beats`; context entries are for continuity only).
First read your chunk end to end and make the idea map (rules.md "Sequences", step 0): mark the passages that develop
ONE idea over several beats and author those as a sequence (one kept stage that holds the thing that changes — a
growing diagram where the narration builds a cause -> effect, the signature object that changes; the people react to
it — start -> change -> result, `continue` on kept beats); passages of separate points stay single beats. No chunk
needs a sequence. Then
consider every beat individually (rules.md "The question for every beat").
HERO MOMENTS in your chunk (rules.md "HERO MOMENTS": 2–3 consecutive beats from different angles, each with its own image or a rich sequence): "The green stamp" (beats 1–1): Close on the clerk's fist slamming a red stamp, then a green one that does not exist.; "One stone, a thousand pebbles" (beats 2–2): A stone chiselled into a heap of pebbles dropped one by one on a calm prince.; "The turkey on day 1000" (beats 4–4): A rising line beside a turkey, then the line cut off at Thanksgiving.; "330 becomes 335" (beats 5–5): A barbell lifted, torn fibres, rest, and the bar plate count rising by five.; "Fat Tony turns $300,000 into $18 million" (beats 7–7): A capped loss line and an open upside line on a trading desk.; "Thales rents the olive presses" (beats 8–8): Deposits in the winter courtyard, then a crowd at the presses in summer.; "The envelope" (beats 12–12): A letter opener slicing a thick envelope on a mahogany desk.. Write the JSON array to C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\authored-1.json.
Validate it parses and has one entry per beat with matching `i`. Do not modify any other file.
Reply with one line: count written.

### Author 2 (beats 42-83)
Follow C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\rules.md exactly (read it, the story bible and the reference it names first).
Your beats: C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\chunk-2.json (author every entry in `beats`; context entries are for continuity only).
First read your chunk end to end and make the idea map (rules.md "Sequences", step 0): mark the passages that develop
ONE idea over several beats and author those as a sequence (one kept stage that holds the thing that changes — a
growing diagram where the narration builds a cause -> effect, the signature object that changes; the people react to
it — start -> change -> result, `continue` on kept beats); passages of separate points stay single beats. No chunk
needs a sequence. Then
consider every beat individually (rules.md "The question for every beat"). Write the JSON array to C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\authored-2.json.
Validate it parses and has one entry per beat with matching `i`. Do not modify any other file.
Reply with one line: count written.

### Author 3 (beats 84-124)
Follow C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\rules.md exactly (read it, the story bible and the reference it names first).
Your beats: C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\chunk-3.json (author every entry in `beats`; context entries are for continuity only).
First read your chunk end to end and make the idea map (rules.md "Sequences", step 0): mark the passages that develop
ONE idea over several beats and author those as a sequence (one kept stage that holds the thing that changes — a
growing diagram where the narration builds a cause -> effect, the signature object that changes; the people react to
it — start -> change -> result, `continue` on kept beats); passages of separate points stay single beats. No chunk
needs a sequence. Then
consider every beat individually (rules.md "The question for every beat"). Write the JSON array to C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\authored-3.json.
Validate it parses and has one entry per beat with matching `i`. Do not modify any other file.
Reply with one line: count written.

### Author 4 (beats 125-163)
Follow C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\rules.md exactly (read it, the story bible and the reference it names first).
Your beats: C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\chunk-4.json (author every entry in `beats`; context entries are for continuity only).
First read your chunk end to end and make the idea map (rules.md "Sequences", step 0): mark the passages that develop
ONE idea over several beats and author those as a sequence (one kept stage that holds the thing that changes — a
growing diagram where the narration builds a cause -> effect, the signature object that changes; the people react to
it — start -> change -> result, `continue` on kept beats); passages of separate points stay single beats. No chunk
needs a sequence. Then
consider every beat individually (rules.md "The question for every beat"). Write the JSON array to C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\authored-4.json.
Validate it parses and has one entry per beat with matching `i`. Do not modify any other file.
Reply with one line: count written.

### Author 5 (beats 164-199)
Follow C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\rules.md exactly (read it, the story bible and the reference it names first).
Your beats: C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\chunk-5.json (author every entry in `beats`; context entries are for continuity only).
First read your chunk end to end and make the idea map (rules.md "Sequences", step 0): mark the passages that develop
ONE idea over several beats and author those as a sequence (one kept stage that holds the thing that changes — a
growing diagram where the narration builds a cause -> effect, the signature object that changes; the people react to
it — start -> change -> result, `continue` on kept beats); passages of separate points stay single beats. No chunk
needs a sequence. Then
consider every beat individually (rules.md "The question for every beat"). Write the JSON array to C:\Users\savas\Cursor\Remotion\wt-book-antifragile\books\antifragile\storyboard\authored-5.json.
Validate it parses and has one entry per beat with matching `i`. Do not modify any other file.
Reply with one line: count written.

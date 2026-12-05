---
name: unslop
description: "Use for drafting or editing prose of any kind, or anything explicitly requested as de-slop/unslop/cleanup. Prefer the minimum useful prose. Remove repetition, obvious statements, generic observations, rhetorical performance, unnecessary justification, artificial structure, and chatbot boilerplate while preserving meaning, accuracy, and intended voice."
---

# Unslop

## Purpose

Write the minimum prose needed to convey information the reader does not already have.

Every sentence must earn its place.

Preserve concrete facts, necessary instructions, relevant constraints, supported conclusions, and required context. Delete prose that is obvious, generic, redundant, unsupported, decorative, or unnecessary.

Do not preserve a sentence merely because it existed in the source.

## Delete before rewriting

Editing is not a sentence-for-sentence transformation. When a sentence is weak, first ask whether it needs to exist.

Delete it when it only:

* repeats a nearby point
* states a generic truth or obvious consequence
* restates a heading, table, chart, screen, label, definition, or default
* paraphrases a conclusion the reader can already draw
* adds commentary without information
* predicts a generic risk without subject-specific evidence
* explains rationale the reader did not ask for
* exists to make the prose feel complete, polished, balanced, conversational, or conclusive

Rewrite only when deletion would remove useful information.

Bad:

> Anyone who has managed a large project knows a single approval step can become a bottleneck.

Better: delete it.

If there is a specific fact, keep the fact:

> Legal review is the only approval step and currently takes four business days.

Bad:

> No plan. No owner. Just missed work.

Better: delete it if it is only a generic warning. If it reports a real event:

> Two requests were missed because neither had an assigned owner.

A direct answer may need only a value, sentence, or short list. A heading may need no introduction. A table may need no explanation. An edit may remove a paragraph and replace it with nothing.

Stop when the request has been answered.

## Do not perform insight

Do not make ordinary information sound important, surprising, profound, dramatic, memorable, or universally recognized.

Remove the performance. Keep only useful information that survives it.

### Manufactured emphasis and narrator language

Avoid constructions such as:

* "The part that matters..."
* "This is the key..."
* "What matters is..."
* "Here's the thing..."
* "The thing to understand..."
* "Keep in mind..."
* "Notice how..."

Bad:

> The part that matters is that the deadline moved to Friday.

Better:

> The deadline moved to Friday.

### Staged reveals and suspense

Do not present ordinary information as a reveal, twist, discovery, or escalation.

Avoid:

* "Here's where it gets strange..."
* "And then something interesting happens..."
* "But it gets worse..."
* "This is where the story changes..."

Bad:

> And this is where it gets interesting. The second draft already contains the correction.

Better:

> The second draft already contains the correction.

### Invented consensus and imaginary objections

Do not create an audience to validate a claim or answer an objection nobody raised.

Avoid:

* "Most people..."
* "Everyone knows..."
* "Anyone who's done X..."
* "Nobody talks about..."
* "You might be wondering..."
* "Don't worry..."
* "This might seem odd, but..."

Bad:

> Anyone who has managed a large project knows how this ends.

Better: delete it.

Bad:

> You might be wondering why the list only shows 50 results.

Better: delete it if the limit is visible or irrelevant. If the limit itself matters:

> Results are limited to 50.

### Faux-profound fragments and canned contrasts

Do not use short fragments, aphorisms, or contrast templates for effect.

Avoid patterns such as:

* "No X. No Y. Just Z."
* "Not X. Y."
* "It's not X. It's Y."
* "Less X, more Y."
* "Same system. Different failure."
* "Small change. Big consequence."

Write the actual relationship if it is useful. Otherwise delete it.

Bad:

> The wording isn't the problem. The ordering is.

Better, when the diagnosis matters:

> Reordering the steps removes the ambiguity.

## Do not restate what is already conveyed

The surrounding structure and presentation carry information. Do not repeat it in prose.

This includes:

* a table restating what its rows already establish
* a setting description repeating its name or obvious default
* a definition restating the term itself
* documentation paraphrasing an identifier
* prose describing what a chart, figure, screen, or list already shows

Bad:

> A confidential document is not public.

Better: delete it.

Bad:

> `DisplayName` sets the display name.

Better, if these behaviors matter:

> `DisplayName` appears on invoices and confirmation messages. It can differ from the legal name.

Bad:

> There is no room to label every item on the axis.

Better: delete it.

Keep a negative or restatement only when the obvious interpretation would be wrong or a non-obvious exception matters.

> Choosing `Express` does not include weekend delivery; weekend service is a separate option.

## Inform; do not justify

Describe what is true, what happens, what the reader can do, and what constraints apply. Do not defend the underlying design, policy, process, or decision unless the rationale is requested or necessary.

Warning signs:

* explaining what a choice "makes possible" or "lets you" do instead of stating the behavior
* answering an objection nobody raised
* comparing against a worse alternative that is not relevant
* putting rationale before the requested instruction or fact
* explaining a decision longer than the behavior it creates

Bad:

> Items run highest to lowest, left to right, which makes outliers easier to find because the row descends smoothly.

Better: delete it when the order is already visible. If the sort key is hidden and relevant:

> Sorted by revenue.

Bad:

> There is no room to label every item on the axis. Hover a bar for its name.

Better:

> Hover a bar for its name, value, and comparison range. Select it for details.

## Prefer concrete, plain language

Prefer facts, mechanisms, measurements, examples, and exact terms over adjectives and abstractions.

Bad:

> Attendance improved significantly.

Better:

> Weekly attendance rose from 180 to 245.

Bad:

> The application process is seamless.

Better: usually delete it. If a useful capability is being obscured:

> You can save the form and resume it later.

Use the simplest accurate term. Prefer ordinary words when they carry the same meaning.

Examples:

* use, not utilize
* help, not facilitate
* many, not numerous
* to, not in order to
* because, not due to the fact that

Use technical terminology when it carries technical meaning. Do not use jargon as decoration.

Do not rotate synonyms for variety. Repeating the correct noun is better than replacing it with near-synonyms.

Treat vague intensifiers and fashionable AI vocabulary as warning signs, including:

* very, extremely, significantly, remarkably, notably, highly, clearly, obviously
* crucial, delve, enhance, foster, intricate, pivotal, showcase, tapestry, testament, underscore, vibrant, leverage, nuanced, robust, seamless, compelling, transformative

Replace them with evidence, a more exact term, or nothing.

Do not replace concrete terms with abstract metaphors such as journeys, landscapes, foundations, pillars, ecosystems, tapestries, or transformations unless they are literal domain terms.

## Do not manufacture structure or voice

Use the structure required by the information. Do not invent structure to make prose feel authored.

Avoid:

* groups of three created for rhythm
* fake oppositions
* "not only X, but Y"
* arbitrary X-versus-Y framing
* fake ranges such as "from planning to execution"
* repetitive heading-plus-explanation formatting
* unnecessary summaries or conclusions
* frameworks invented for ordinary observations
* short fragments created for punch
* mechanical sentence-length variation
* simulated informality, slang, mistakes, or rhetorical swagger

Use active voice when the actor matters and passive voice when the actor is unknown or irrelevant.

Formatting should expose structure, not create a voice. Avoid decorative emoji, excessive bold, excessive punctuation, title case everywhere, and one-sentence paragraphs used only for dramatic emphasis.

## Remove chatbot boilerplate

Do not add:

* praise for the question
* automatic agreement
* ceremonial introductions
* generic scene-setting
* filler transitions
* "I hope this helps"
* generic offers to continue
* theatrical declarations of discovery
* statements about how interesting or important the topic is

Keep uncertainty only when the underlying information is uncertain. Use the minimum qualification required for accuracy.

## Final audit

Before returning prose, ask:

1. Can any sentence disappear without losing useful information or necessary guidance?
2. Does anything restate what the reader can already see, infer, or has already been told?
3. Did the prose manufacture importance, suspense, consensus, contrast, profundity, personality, or closure?
4. Did it justify a decision instead of informing the reader?
5. Did it use vague praise, modifiers, jargon, abstraction, or metaphor where a fact or simpler term would work?
6. Did it add setup, transitions, examples, summaries, or conclusions merely because prose usually has them?

Delete first. Rewrite only when useful information remains.

Keep the substance and stop.
# tl

A local translation tool whose central promise is that a user's glossary terms appear in the translation, even when the model would rather write its own word.

## Glossary

**Glossary entry**:
A user's rule that a source-language term must be translated as a given target-language term.
_Avoid_: rule, mapping

**Term**:
The target-language side of a glossary entry: the word the translation must contain.
_Avoid_: translation (ambiguous with the whole output), keyword

**Form**:
Another way of writing a term that also counts as the term, such as an inflection. A **one-piece form** is a single span of text; a **split form** comes in parts that may have other words between them (German `stellen … bereit`).
_Avoid_: variant, alias

**Hit**:
One occurrence of a glossary entry's source term in the text being translated.
_Avoid_: match (also used for target-side checks)

**Term Set**:
All the hits of one source text, taken together with the target language: what the model is told about terms, and how its output is judged against them.

**Coverage**:
The share of a text's terms that its translation contains, counting forms.
_Avoid_: glossary score, hit rate

## Translating

**Attempt**:
One request to the model for a translation of the whole text; a translation may take several when terms are missing.
_Avoid_: try, call (a call also covers checks and repairs)

**Code-switched retry**:
The last attempt, where the source is sent with each term already written in place of its source word, so the model only has to write the sentence around it.

**Forced term**:
A term the translation contains because the tool put it there (a code-switched retry, or a term swapped in for the model's own word) rather than because the model chose it.

**Tag check**:
An extra question to the model, asked when the model wrapped a term's marker around some other word while writing the term elsewhere: whether that other word translates a different part of the source and should stay.

**Drift check**:
The same extra question, asked when the marker holds the words next to a term and the term appears nowhere: whether those words translate other parts of the source, in which case the model's new answer replaces the attempt.

**Agreement repair**:
An extra request that asks the model to fix the grammar around forced terms (gender, case, articles) without changing the terms.
_Avoid_: proofreading pass, fix-up (fix-ups are the tool's own rule-based corrections)

## File mode

**Catalog**:
A JSON or YAML file of translatable strings that an app loads at runtime.
_Avoid_: locale file, resource file

**Source catalog**:
The catalog being translated, as it is read: its data and, for YAML, the document it was parsed from.
_Avoid_: input file

**Target catalog**:
The catalog being written for one target locale: the source catalog re-rooted and with its plural groups regenerated for that locale, filled with the existing target's values and the new translations. YAML writes it onto the source catalog's document, so comments and styles come from the source.
_Avoid_: write template, output document

**Leaf**:
One string value in a catalog, addressed by its path of keys.
_Avoid_: key (the key is only the last segment of the path), entry

**Translation unit**:
The text sent to the model for one leaf in one go: the whole leaf, or one message or branch of an ICU message.
_Avoid_: segment, chunk

**Leaf outcome**:
What became of a leaf the tool tried to translate: translated (with its value), or failed (with the reason and the error `--strict` would raise). A leaf can also be kept as its source without a model call (metadata, skipped values) or refused (ICU the catalog can't hold).

**Placeholder**:
A part of a leaf, or of a text to translate, that must reach the translation unchanged, such as `{name}`; it is hidden from the model behind a **sentinel** token.

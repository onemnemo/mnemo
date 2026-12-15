# Translating Mnemo

Mnemo is available in English, French, German, Spanish, Japanese and Norwegian Bokmål. Fixing a
translation is a pull request that edits JSON files. You do not need to build the app. To add a
new language, open an issue first.

## Where the strings live

Every string a user can read is a key in a JSON file, one file per language. Language codes are
`en`, `de`, `es`, `fr`, `ja` and `nb`.

- Shared strings, settings and most of the app: `Mnemo.Infrastructure/Languages/<code>.json`
- Strings that belong to one module live beside that module, in a `Translations` folder:
  - `Mnemo.Infrastructure/Modules/Notes/Translations/<code>.json`
  - `Mnemo.Infrastructure/Modules/Flashcards/Translations/<code>.json`
  - `Mnemo.Infrastructure/Modules/Mindmap/Translations/<code>.json`
  - `Mnemo.Infrastructure/Modules/Overview/Widgets/<Widget>/Translations/<code>.json`

Each file groups its keys under a namespace, such as `"Common"` or `"Notes"`:

```json
{
  "Common": {
    "Cancel": "Avbryt",
    "Save": "Lagre"
  }
}
```

English (`en.json`) is the source. Every other language has the same namespaces and keys with
the text translated.

## Fixing a translation

1. Find the English text in the `en.json` files above, and note its namespace and key.
2. Open the same file for your language and change the value under the same namespace and key.
   Keep the key exactly as it is.
3. Keep placeholders such as `{0}` and `{count}` in the text. They are filled in when the app runs,
   and you can move them to wherever your language needs them.
4. A text that depends on a number is a set of keys with the same base name and a suffix for
   each plural form: `_one`, `_few`, `_many` and `_other`. The app picks the form your language
   uses for the number. Every language has `_other`. English, French, German, Spanish and Norwegian
   also have `_one`, and Japanese has only `_other`. French uses `_one` for 0 as well as 1. Use
   the placeholder in every form rather than writing the number out. Some older keys are still a
   pair ending in `One` and `Many`. Translate both, and in Japanese repeat the same text in both.
5. Edit only the lines you mean to change. Several people edit these files, so a pull request that
   reformats a whole file is hard to review and easy to conflict with.

The app reads translations when it starts, so restart it to see your change if you run it
locally.

## The snapshot test

`Mnemo.Host.Tests/I18n/TranslationBundleSnapshotTests.cs` compares every string the app serves,
in every language, with a recording in `TranslationBundleSnapshot.baseline.txt` next to it. Any
change to a translation changes that recording, so the test fails until the recording is updated
in the same pull request. If you cannot run .NET, leave it to us and we will update it before
merging.

To update it yourself, from PowerShell at the repository root:

```powershell
$env:MNEMO_I18N_SNAPSHOT_UPDATE = '1'; dotnet test Mnemo.Host.Tests --filter TranslationBundleSnapshotTests; Remove-Item Env:MNEMO_I18N_SNAPSHOT_UPDATE
```

Then run the test once more without the variable, check that it passes, and commit the updated
recording with your change. Read its diff first: it should only show the strings you meant to
change.

## Adding a language

Open an issue naming the language and saying whether you can keep it up to date. A language
that is not kept up to date shows users a mix of that language and English, so a new language
needs someone to maintain it.

Adding one involves:

- a `<code>.json` file in `Mnemo.Infrastructure/Languages` and in every module `Translations`
  folder listed above, with every key from the English file
- an entry in the list of available languages in
  `Mnemo.Infrastructure/Services/LocalizationService.cs`
- the language code in `ServedTranslationBundle.Cultures` in
  `Mnemo.Host.Tests/I18n/ServedTranslationBundle.cs`, and an updated snapshot recording

## Spelling languages

Spell checking in notes is kept apart from the interface translations. A language can be in the
interface without spell checking, and the other way around. Spelling languages come from three
places:

- On Windows and macOS, the spell checker built into the operating system, for every language
  installed there.
- Hunspell dictionaries bundled with Mnemo, currently English and Spanish. They live in
  `Mnemo.Infrastructure/Dictionaries/Proofing`, each copied unmodified from a pinned download,
  with its source, version, license and checksums recorded in `manifest.json` and
  `PROVENANCE.md`. A test checks those checksums on every run.
- Hunspell dictionaries that users add themselves, as a `.aff` and `.dic` file pair, from the
  spelling settings.

If you know of a well maintained Hunspell dictionary for a language the operating systems do not
cover well, open an issue with a link to it and its license. The license decides whether we can
bundle it, so that is the first thing we look at.

## Commits and pull requests

Translation changes follow the same rules as any other change, described in
[CONTRIBUTING.md](CONTRIBUTING.md). Use the `i18n` scope, for example
`fix(i18n): use the formal form in the German review buttons`, and add a line under
`## Unreleased` in `CHANGELOG.md` when users will notice the change.

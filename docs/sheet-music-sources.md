# Sheet music sources

Where the built-in library could legally get its pieces. Checked 2026-12-23 by reading web pages. **Nothing has been downloaded.** This is not legal advice.

## The rule

A piece needs **two** things to be safe to include:

1. **The music itself is free.** In the US, that means first published before 1931 (as of 2026), according to [IMSLP's guide](https://imslp.org/wiki/IMSLP:Copyright_Made_Simple). Other countries have different rules.
2. **This particular file is free.** A new arrangement, or an editor's additions, can have its own copyright even when the original music is old.

For every piece in the library, record its source link, license, who made the file, and the date checked.

## Best places to start

| Source | What it has | Format | License | Watch out for |
|---|---|---|---|---|
| [PDMX](https://zenodo.org/records/15571083) | Over 250,000 scores originally from MuseScore | MusicXML, PDF, MIDI | Dataset is CC BY 4.0 (credit required). Scores are marked public domain or CC0. | About 12% had conflicting copyright labels, so use only its `no_license_conflict` set (222,856 scores). Not only piano. Uploaded by the public, so check each piece. About 14 GB in full. |
| [Mutopia](https://www.mutopiaproject.org/) | About 2,100 classical pieces, including Bach and Beethoven keyboard works | PDF, MIDI, LilyPond | Public domain, CC BY or CC BY-SA, [listed per piece](https://www.mutopiaproject.org/legal.html) | No MusicXML mentioned. CC BY needs credit; CC BY-SA also puts conditions on shared changes. |

**Suggested plan:** hand-pick about 20 beginner pieces from PDMX that cover different skills, and check each one by eye. Use Mutopia to fill gaps.

## Useful, but check first

| Source | Why it's interesting | Not yet known |
|---|---|---|
| [IMSLP](https://imslp.org) | Huge library, mostly PDFs, some with MusicXML | Rights vary by file and country. Rules on automated downloads were not found on the pages read. |
| [ASAP dataset](https://github.com/fosfrancesco/asap-dataset) | 222 classical piano scores matched to 1,068 performances. Could also help test score matching. | License not checked |
| [Mozart piano sonatas](https://github.com/craigsapp/mozart-piano-sonatas) | 17 sonatas, with a way to convert to MusicXML | License file not read. Probably too hard for beginners. |
| [MuseScore.com](https://musescore.com) | Huge, and has many fan arrangements | Its terms page would not load. Being free to view does not make a score free to reuse. |

## Not a fit

- **[OpenScore](https://github.com/OpenScore):** CC0, so very safe, but its two GitHub collections are songs for voice and piano, and string quartets. No solo piano set was found.
- **[CIPI](https://zenodo.org/records/8037327):** piano scores with difficulty levels, but restricted to non-profit and academic research, on request.

## Songs the player imports

Modern songs, including most anime music, are usually still under copyright, and so are arrangements of them. The player can import files they obtained legally for their own practice, but the app should:

- keep imported songs private to that player
- never add them to the built-in library or recommend them to anyone else

## Where Simply Piano gets its music

No full explanation was found. At least some is licensed from publishers: in July 2026, [Oxford University Press announced](https://corp.oup.com/?p=6927) that content from its piano method, including *Piano Time* and *Tunes for Ten Fingers*, was coming to Simply Piano. Being inside that app does not make music free to reuse, so don't take anything from it.

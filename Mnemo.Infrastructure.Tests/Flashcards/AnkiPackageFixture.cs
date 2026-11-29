using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using ZstdSharp;

namespace Mnemo.Infrastructure.Tests.Flashcards;

internal enum AnkiFixtureLayout
{
    Legacy,

    Modern,
}

internal sealed record AnkiFixtureScheduling(
    int Type = 0,
    int Queue = 0,
    long Due = 0,
    int Interval = 0,
    int Factor = 2500,
    int Reps = 0,
    int Lapses = 0,
    long OriginalDue = 0,
    long OriginalDeckId = 0);

internal sealed record AnkiFixtureTemplate(string Name, string QuestionFormat, string AnswerFormat);

internal sealed record AnkiFixtureNoteType(
    long Id,
    string Name,
    IReadOnlyList<string> FieldNames,
    IReadOnlyList<AnkiFixtureTemplate> Templates,
    bool IsCloze = false,
    string Css = "");

internal sealed record AnkiFixtureReview(
    DateTimeOffset At,
    int Ease,
    int Interval,
    int LastInterval = 0,
    int Type = 1,
    int Factor = 2500);

internal sealed record AnkiFixtureCardRow(
    int Ord,
    AnkiFixtureScheduling? Scheduling = null,
    string? DeckName = null,
    IReadOnlyList<AnkiFixtureReview>? Reviews = null,
    string Data = "",
    int Flags = 0);

internal sealed record AnkiFixtureCard(
    string DeckName,
    string FrontHtml,
    string BackHtml,
    string Tags = "",
    IReadOnlyList<string>? ExtraFields = null,
    AnkiFixtureScheduling? Scheduling = null,
    AnkiFixtureNoteType? NoteType = null,
    IReadOnlyList<AnkiFixtureCardRow>? CardRows = null,
    IReadOnlyList<AnkiFixtureReview>? Reviews = null);

internal static class AnkiPackageFixture
{
    public const char UnitSeparator = '';

    public const string TestCollection = "Anki packages";

    public const long CollectionCreatedAtUnixSeconds = 1_600_000_000L;

    public static DateTimeOffset CollectionCreatedAt => DateTimeOffset.FromUnixTimeSeconds(CollectionCreatedAtUnixSeconds);

    public static string NewImagesDirectory()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"mnemo-tests-anki-images-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        return directory;
    }

    private const long FirstDeckId = 1500000000001L;
    private const long BasicNotetypeId = 1608194021001L;
    private const string BasicNotetypeName = "Basic";

    public static long DeckIdFor(IReadOnlyList<AnkiFixtureCard> cards, string deckName)
    {
        var index = DeckNames(cards).IndexOf(deckName);
        if (index < 0)
            throw new ArgumentException($"No fixture deck named '{deckName}'.", nameof(deckName));
        return FirstDeckId + index;
    }

    private static List<string> DeckNames(IReadOnlyList<AnkiFixtureCard> cards)
    {
        var seen = new List<string>();
        foreach (var card in cards)
        {
            foreach (var name in new[] { card.DeckName }.Concat(
                card.CardRows?.Select(r => r.DeckName ?? card.DeckName) ?? []))
            {
                if (!seen.Contains(name, StringComparer.Ordinal))
                    seen.Add(name);
            }
        }

        return seen;
    }

    public static async Task<string> WriteAsync(
        AnkiFixtureLayout layout,
        IReadOnlyList<AnkiFixtureCard> cards,
        IReadOnlyDictionary<string, byte[]> media)
    {
        var workRoot = Path.Combine(Path.GetTempPath(), $"mnemo_anki_fixture_{Guid.NewGuid():N}");
        Directory.CreateDirectory(workRoot);
        var packagePath = Path.Combine(Path.GetTempPath(), $"mnemo_anki_{Guid.NewGuid():N}.apkg");

        try
        {
            var collectionPath = Path.Combine(workRoot, "collection.db");
            await WriteCollectionAsync(collectionPath, layout, cards).ConfigureAwait(false);

            if (layout == AnkiFixtureLayout.Legacy)
                WriteLegacyPackage(packagePath, collectionPath, media);
            else
                await WriteModernPackageAsync(packagePath, collectionPath, workRoot, media).ConfigureAwait(false);

            return packagePath;
        }
        finally
        {
            try { Directory.Delete(workRoot, recursive: true); } catch (IOException) { }
        }
    }

    private static void WriteLegacyPackage(string packagePath, string collectionPath, IReadOnlyDictionary<string, byte[]> media)
    {
        using var file = File.Create(packagePath);
        using var archive = new ZipArchive(file, ZipArchiveMode.Create);

        WriteEntry(archive, "collection.anki2", File.ReadAllBytes(collectionPath));

        var mediaTable = new Dictionary<string, string>(StringComparer.Ordinal);
        var slot = 0;
        foreach (var (name, bytes) in media)
        {
            var storedName = slot.ToString(CultureInfo.InvariantCulture);
            WriteEntry(archive, storedName, bytes);
            mediaTable[storedName] = name;
            slot++;
        }

        WriteEntry(archive, "media", Encoding.UTF8.GetBytes(JsonSerializer.Serialize(mediaTable)));
    }

    private static async Task WriteModernPackageAsync(
        string packagePath,
        string collectionPath,
        string workRoot,
        IReadOnlyDictionary<string, byte[]> media)
    {
        var stubPath = Path.Combine(workRoot, "stub.db");
        await WriteCollectionAsync(stubPath, AnkiFixtureLayout.Legacy, Array.Empty<AnkiFixtureCard>()).ConfigureAwait(false);

        using var file = File.Create(packagePath);
        using var archive = new ZipArchive(file, ZipArchiveMode.Create);

        WriteEntry(archive, "meta", [0x08, 0x03]);

        WriteEntry(archive, "collection.anki2", File.ReadAllBytes(stubPath));
        WriteEntry(archive, "collection.anki21b", Compress(File.ReadAllBytes(collectionPath)));

        var entries = new List<byte[]>();
        var slot = 0;
        foreach (var (name, bytes) in media)
        {
            WriteEntry(archive, slot.ToString(CultureInfo.InvariantCulture), Compress(bytes));
            entries.Add(MediaEntryBytes(name, bytes.Length));
            slot++;
        }

        WriteEntry(archive, "media", Compress(MediaEntriesBytes(entries)));
    }

    private static byte[] MediaEntriesBytes(IReadOnlyList<byte[]> entries)
    {
        var buffer = new List<byte>();
        foreach (var entry in entries)
        {
            buffer.Add(0x0A);
            buffer.AddRange(Varint((ulong)entry.Length));
            buffer.AddRange(entry);
        }

        return buffer.ToArray();
    }

    private static byte[] MediaEntryBytes(string name, int size)
    {
        var nameBytes = Encoding.UTF8.GetBytes(name);
        var buffer = new List<byte> { 0x0A };
        buffer.AddRange(Varint((ulong)nameBytes.Length));
        buffer.AddRange(nameBytes);

        buffer.Add(0x10);
        buffer.AddRange(Varint((ulong)size));
        return buffer.ToArray();
    }

    private static IEnumerable<byte> Varint(ulong value)
    {
        while (value >= 0x80)
        {
            yield return (byte)(value | 0x80);
            value >>= 7;
        }

        yield return (byte)value;
    }

    private static byte[] Compress(byte[] payload)
    {
        using var compressor = new Compressor();
        return compressor.Wrap(payload).ToArray();
    }

    private static void WriteEntry(ZipArchive archive, string name, byte[] bytes)
    {
        var entry = archive.CreateEntry(name, CompressionLevel.NoCompression);
        using var stream = entry.Open();
        stream.Write(bytes, 0, bytes.Length);
    }

    private static async Task WriteCollectionAsync(string databasePath, AnkiFixtureLayout layout, IReadOnlyList<AnkiFixtureCard> cards)
    {
        await using var connection = new SqliteConnection($"Data Source={databasePath};Pooling=False");
        await connection.OpenAsync().ConfigureAwait(false);

        await ExecAsync(connection, """
            CREATE TABLE col (id INTEGER PRIMARY KEY, crt INTEGER, mod INTEGER, scm INTEGER, ver INTEGER,
                dty INTEGER, usn INTEGER, ls INTEGER, conf TEXT, models TEXT, decks TEXT, dconf TEXT, tags TEXT);
            CREATE TABLE notes (id INTEGER PRIMARY KEY, guid TEXT, mid INTEGER, mod INTEGER, usn INTEGER,
                tags TEXT, flds TEXT, sfld TEXT, csum INTEGER, flags INTEGER, data TEXT);
            CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER, mod INTEGER,
                usn INTEGER, type INTEGER, queue INTEGER, due INTEGER, ivl INTEGER, factor INTEGER,
                reps INTEGER, lapses INTEGER, left INTEGER, odue INTEGER, odid INTEGER, flags INTEGER, data TEXT);
            CREATE TABLE revlog (id INTEGER PRIMARY KEY, cid INTEGER, usn INTEGER, ease INTEGER,
                ivl INTEGER, lastIvl INTEGER, factor INTEGER, time INTEGER, type INTEGER);
            """).ConfigureAwait(false);

        var deckIds = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var name in DeckNames(cards))
            deckIds[name] = FirstDeckId + deckIds.Count;

        if (layout == AnkiFixtureLayout.Legacy)
        {
            await WriteLegacyNameColumnsAsync(connection, deckIds, cards).ConfigureAwait(false);
        }
        else
        {
            await WriteModernNameTablesAsync(connection, deckIds, cards).ConfigureAwait(false);
        }

        var noteId = 100L;
        var cardId = 200L;
        var usedReviewIds = new HashSet<long>();
        foreach (var card in cards)
        {
            var fields = $"{card.FrontHtml}{UnitSeparator}{card.BackHtml}";
            if (card.ExtraFields is { Count: > 0 })
                fields += UnitSeparator + string.Join(UnitSeparator, card.ExtraFields);

            await ExecAsync(
                connection,
                "INSERT INTO notes(id,guid,mid,mod,usn,tags,flds,sfld,csum,flags,data) " +
                "VALUES(@id, @guid, @mid, 0, 0, @tags, @flds, '', 0, 0, '');",
                ("@id", noteId),
                ("@guid", $"g{noteId}"),
                ("@mid", card.NoteType?.Id ?? BasicNotetypeId),
                ("@tags", card.Tags),
                ("@flds", fields)).ConfigureAwait(false);

            var rows = card.CardRows is { Count: > 0 } listed
                ? listed
                : (card.NoteType is { Templates.Count: > 0 } noteType
                    ? [.. Enumerable.Range(0, noteType.Templates.Count).Select(ord => new AnkiFixtureCardRow(ord))]
                    : new AnkiFixtureCardRow[] { new(0) });

            foreach (var row in rows)
            {
                var scheduling = row.Scheduling ?? card.Scheduling ?? new AnkiFixtureScheduling();
                await ExecAsync(
                    connection,
                    "INSERT INTO cards(id,nid,did,ord,mod,usn,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data) " +
                    "VALUES(@id, @nid, @did, @ord, 0, 0, @type, @queue, @due, @ivl, @factor, @reps, @lapses, 0, @odue, @odid, @flags, @data);",
                    ("@id", cardId),
                    ("@nid", noteId),
                    ("@did", deckIds[row.DeckName ?? card.DeckName]),
                    ("@ord", row.Ord),
                    ("@type", scheduling.Type),
                    ("@queue", scheduling.Queue),
                    ("@due", scheduling.Due),
                    ("@ivl", scheduling.Interval),
                    ("@factor", scheduling.Factor),
                    ("@reps", scheduling.Reps),
                    ("@lapses", scheduling.Lapses),
                    ("@odue", scheduling.OriginalDue),
                    ("@odid", scheduling.OriginalDeckId),
                    ("@flags", row.Flags),
                    ("@data", row.Data)).ConfigureAwait(false);

                var reviews = row.Reviews ?? (card.CardRows is { Count: > 0 } ? null : card.Reviews);
                foreach (var review in reviews ?? [])
                    await WriteReviewAsync(connection, usedReviewIds, cardId, review).ConfigureAwait(false);

                cardId++;
            }

            noteId++;
        }
    }

    private static async Task WriteReviewAsync(
        SqliteConnection connection, HashSet<long> usedIds, long cardId, AnkiFixtureReview review)
    {
        var id = review.At.ToUnixTimeMilliseconds();
        while (!usedIds.Add(id))
            id++;

        await ExecAsync(
            connection,
            "INSERT INTO revlog(id,cid,usn,ease,ivl,lastIvl,factor,time,type) " +
            "VALUES(@id, @cid, 0, @ease, @ivl, @lastIvl, @factor, 8000, @type);",
            ("@id", id),
            ("@cid", cardId),
            ("@ease", review.Ease),
            ("@ivl", review.Interval),
            ("@lastIvl", review.LastInterval),
            ("@factor", review.Factor),
            ("@type", review.Type)).ConfigureAwait(false);
    }

    private static List<AnkiFixtureNoteType> DeclaredNoteTypes(IReadOnlyList<AnkiFixtureCard> cards)
    {
        var declared = new List<AnkiFixtureNoteType>();
        foreach (var card in cards)
        {
            if (card.NoteType is { } noteType && !declared.Exists(t => t.Id == noteType.Id))
                declared.Add(noteType);
        }

        return declared;
    }

    private static Dictionary<string, object?> ModelJson(AnkiFixtureNoteType noteType)
    {
        var fields = new List<object?>();
        for (var i = 0; i < noteType.FieldNames.Count; i++)
            fields.Add(new Dictionary<string, object?> { ["name"] = noteType.FieldNames[i], ["ord"] = i });

        var templates = new List<object?>();
        for (var i = 0; i < noteType.Templates.Count; i++)
        {
            var template = noteType.Templates[i];
            templates.Add(new Dictionary<string, object?>
            {
                ["name"] = template.Name,
                ["ord"] = i,
                ["qfmt"] = template.QuestionFormat,
                ["afmt"] = template.AnswerFormat,
            });
        }

        return new Dictionary<string, object?>
        {
            ["id"] = noteType.Id,
            ["name"] = noteType.Name,
            ["type"] = noteType.IsCloze ? 1 : 0,
            ["css"] = noteType.Css,
            ["flds"] = fields,
            ["tmpls"] = templates,
        };
    }

    private static async Task WriteLegacyNameColumnsAsync(
        SqliteConnection connection,
        IReadOnlyDictionary<string, long> deckIds,
        IReadOnlyList<AnkiFixtureCard> cards)
    {
        var decks = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var (name, id) in deckIds)
            decks[id.ToString(CultureInfo.InvariantCulture)] = new Dictionary<string, object?> { ["id"] = id, ["name"] = name };

        var models = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            [BasicNotetypeId.ToString(CultureInfo.InvariantCulture)] =
                new Dictionary<string, object?> { ["id"] = BasicNotetypeId, ["name"] = BasicNotetypeName }
        };

        foreach (var noteType in DeclaredNoteTypes(cards))
            models[noteType.Id.ToString(CultureInfo.InvariantCulture)] = ModelJson(noteType);

        await ExecAsync(
            connection,
            "INSERT INTO col(id,crt,mod,scm,ver,dty,usn,ls,conf,models,decks,dconf,tags) " +
            "VALUES(1, @crt, 0, 0, 11, 0, 0, 0, '{}', @models, @decks, '{}', '{}');",
            ("@crt", CollectionCreatedAtUnixSeconds),
            ("@models", JsonSerializer.Serialize(models)),
            ("@decks", JsonSerializer.Serialize(decks))).ConfigureAwait(false);
    }

    private static async Task WriteModernNameTablesAsync(
        SqliteConnection connection,
        IReadOnlyDictionary<string, long> deckIds,
        IReadOnlyList<AnkiFixtureCard> cards)
    {
        await ExecAsync(connection, """
            CREATE TABLE decks (id INTEGER PRIMARY KEY, name TEXT NOT NULL, mtime_secs INTEGER NOT NULL,
                usn INTEGER NOT NULL, common BLOB NOT NULL, kind BLOB NOT NULL);
            CREATE TABLE notetypes (id INTEGER PRIMARY KEY, name TEXT NOT NULL, mtime_secs INTEGER NOT NULL,
                usn INTEGER NOT NULL, config BLOB NOT NULL);
            """).ConfigureAwait(false);

        await ExecAsync(
            connection,
            "INSERT INTO col(id,crt,mod,scm,ver,dty,usn,ls,conf,models,decks,dconf,tags) " +
            "VALUES(1, @crt, 0, 0, 18, 0, 0, 0, '{}', '', '', '{}', '{}');",
            ("@crt", CollectionCreatedAtUnixSeconds)).ConfigureAwait(false);

        foreach (var (name, id) in deckIds)
        {
            await ExecAsync(
                connection,
                "INSERT INTO decks(id,name,mtime_secs,usn,common,kind) VALUES(@id, @name, 0, 0, x'', x'');",
                ("@id", id),
                ("@name", name.Replace("::", UnitSeparator.ToString(), StringComparison.Ordinal))).ConfigureAwait(false);
        }

        await ExecAsync(
            connection,
            "INSERT INTO notetypes(id,name,mtime_secs,usn,config) VALUES(@id, @name, 0, 0, x'');",
            ("@id", BasicNotetypeId),
            ("@name", BasicNotetypeName)).ConfigureAwait(false);

        foreach (var noteType in DeclaredNoteTypes(cards))
        {
            if (noteType.Id == BasicNotetypeId)
                continue;
            await ExecAsync(
                connection,
                "INSERT INTO notetypes(id,name,mtime_secs,usn,config) VALUES(@id, @name, 0, 0, x'');",
                ("@id", noteType.Id),
                ("@name", noteType.Name)).ConfigureAwait(false);
        }
    }

    private static async Task ExecAsync(SqliteConnection connection, string sql, params (string Name, object Value)[] parameters)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
            command.Parameters.AddWithValue(name, value);
        await command.ExecuteNonQueryAsync().ConfigureAwait(false);
    }
}

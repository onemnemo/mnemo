using Microsoft.Data.Sqlite;
using Mnemo.Core.Enums;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.ImportExport.Adapters;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Packaging;
using Mnemo.Infrastructure.Services.Packaging.PayloadHandlers;
using Mnemo.Infrastructure.Tests.Notes;
using Mnemo.Infrastructure.Tests.Proofing;
using static Mnemo.Infrastructure.Tests.Databases.NoteStoreKit;

namespace Mnemo.Infrastructure.Tests.Databases;

public sealed class DatabasePackageTests
{
    private const string Status = "k3m9x2ab";

    [Fact]
    public async Task A_database_arrives_in_another_profile_with_its_id_rows_and_cells()
    {
        await using var source = await Profile.CreateAsync();
        var (host, database) = await source.SeedAsync();
        await using var package = new PackageFile();
        await source.ExportAsync(package, host.NoteId);

        await using var target = await Profile.CreateAsync();
        var import = await target.ImportAsync(package, ImportConflictPolicy.KeepBoth);

        Assert.True(import.Success);
        Assert.Empty(import.Warnings);
        var arrived = Assert.Single(await target.Databases.ListAsync());
        Assert.Equal(database.Id, arrived.Id);
        Assert.Equal(host.NoteId, arrived.HostNoteId);
        Assert.Equal(database.CreatedAt, arrived.CreatedAt);
        Assert.True(await target.Databases.IsLiveAsync(arrived.Id));
        var rows = await target.Databases.ListRowsAsync(arrived.Id);
        Assert.Equal(["Row 0", "Row 1", "Row 2"], rows.Select(r => r.Title));
        Assert.Equal("opt11111", Assert.IsType<OptionCell>(rows[1].Values[Status]).OptionId);
        foreach (var row in rows)
            Assert.Equal(host.NoteId, (await target.Notes.GetNoteAsync(row.NoteId))!.ParentNoteId);
    }

    [Fact]
    public async Task Keep_both_makes_a_second_database_and_leaves_the_first_alone()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, database) = await profile.SeedAsync();
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);

        var import = await profile.ImportAsync(package, ImportConflictPolicy.KeepBoth);

        Assert.Empty(import.Warnings);
        var all = await profile.Databases.ListAsync();
        Assert.Equal(2, all.Count);
        var copy = Assert.Single(all, d => d.Id != database.Id);
        Assert.NotEqual(host.NoteId, copy.HostNoteId);
        var copyHost = (await profile.Notes.GetNoteAsync(copy.HostNoteId))!;
        Assert.Equal(copy.Id, Assert.IsType<DatabasePayload>(Assert.Single(copyHost.Blocks!).Payload).DatabaseId);
        Assert.True(await profile.Databases.IsLiveAsync(copy.Id));
        var copyRows = await profile.Databases.ListRowsAsync(copy.Id);
        Assert.Equal(3, copyRows.Count);
        Assert.DoesNotContain(copyRows, r => r.NoteId.StartsWith("row-", StringComparison.Ordinal));
        Assert.Equal(["Row 0", "Row 1", "Row 2"], copyRows.Select(r => r.Title));
        Assert.StartsWith("Host host (", copyHost.Title, StringComparison.Ordinal);
        Assert.Equal(3, (await profile.Databases.ListRowsAsync(database.Id)).Count);
    }

    private const string View = "p8w2n5qr";

    private static async Task<List<string>> TitlesAsync(Profile profile, string databaseId) =>
        [.. (await profile.Databases.ListRowsAsync(databaseId)).OrderBy(r => r.KeyIn(View), StringComparer.Ordinal).Select(r => r.Title)];

    [Fact]
    public async Task The_order_of_a_view_travels_and_a_replace_puts_it_back()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, database) = await profile.SeedAsync();
        await profile.Databases.PlaceRowAsync("row-2", View, null, "row-0");
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);

        await profile.ImportAsync(package, ImportConflictPolicy.KeepBoth);
        var copy = Assert.Single(await profile.Databases.ListAsync(), d => d.Id != database.Id);
        Assert.Equal(["Row 2", "Row 0", "Row 1"], await TitlesAsync(profile, copy.Id));

        await profile.Databases.PlaceRowAsync("row-0", View, null, null);
        await profile.Databases.PlaceRowAsync("row-2", View, null, null);
        await profile.ImportAsync(package, ImportConflictPolicy.Replace);
        Assert.Equal(["Row 2", "Row 0", "Row 1"], await TitlesAsync(profile, database.Id));
        Assert.Empty((await profile.Databases.GetRowAsync("row-0"))!.Orders);
    }

    [Fact]
    public async Task A_place_that_cannot_be_used_is_dropped_and_the_row_still_arrives()
    {
        await using var profile = await Profile.CreateAsync();
        var (_, database) = await profile.SeedAsync();
        var rows = (await profile.Databases.ListRowsAsync(database.Id))
            .Select(r => new AttachedRow(r.NoteId, r.SortKey, r.Values, r.UpdatedAt)
            {
                Orders = new Dictionary<string, string> { [View] = r.NoteId == "row-2" ? "001" : "BAD", ["gone1111"] = "k" },
            })
            .ToList();

        var attached = await profile.Databases.AttachAsync(database, rows);

        Assert.Equal(3, attached.Value!.Attached);
        Assert.Equal(["Row 2", "Row 0", "Row 1"], await TitlesAsync(profile, database.Id));
        Assert.Equal([0, 0, 1], (await profile.Databases.ListRowsAsync(database.Id)).Select(r => r.Orders.Count));
    }

    [Fact]
    public async Task Replace_puts_the_package_cells_back_in_place()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, database) = await profile.SeedAsync();
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);
        await profile.Databases.UpdateRowAsync("row-1", row => row with { Values = new Dictionary<string, CellValue>() });
        Assert.Empty((await profile.Databases.GetRowAsync("row-1"))!.Values);
        var extra = new NewRow(NewNote("row-extra", "Added later"));
        Assert.True((await profile.Databases.CreateRowsAsync(database.Id, [extra], null)).IsSuccess);

        var import = await profile.ImportAsync(package, ImportConflictPolicy.Replace);

        Assert.Empty(import.Warnings);
        var stored = Assert.Single(await profile.Databases.ListAsync());
        Assert.Equal(database.Id, stored.Id);
        var rows = await profile.Databases.ListRowsAsync(database.Id);
        Assert.Equal("opt11111", Assert.IsType<OptionCell>(rows.Single(r => r.NoteId == "row-1").Values[Status]).OptionId);
        Assert.Contains(rows, r => r.NoteId == "row-extra");
        Assert.Equal(4, rows.Count);
    }

    [Fact]
    public async Task Replace_takes_a_deleted_database_back_out_of_the_trash()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, database) = await profile.SeedAsync();
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);
        await profile.Store.CommitAsync(host.NoteId, [], host.Ver, "delete");
        var holder = await profile.Databases.MoveToHolderAsync(database.Id);
        Assert.NotNull(await profile.Store.CaptureNoteAsync(holder!, "entry"));

        var import = await profile.ImportAsync(package, ImportConflictPolicy.Replace);

        Assert.Empty(import.Warnings);
        var stored = Assert.Single(await profile.Databases.ListAsync());
        Assert.Equal((database.Id, host.NoteId), (stored.Id, stored.HostNoteId));
        Assert.True(await profile.Databases.IsLiveAsync(database.Id));
        Assert.Equal(3, (await profile.Databases.ListRowsAsync(database.Id)).Count);
        Assert.Null(await profile.Notes.GetNoteAsync(holder!));
    }

    [Theory]
    [InlineData(ImportConflictPolicy.KeepBoth)]
    [InlineData(ImportConflictPolicy.Skip)]
    public async Task Only_a_replace_touches_a_deleted_database(ImportConflictPolicy policy)
    {
        await using var profile = await Profile.CreateAsync();
        var (host, database) = await profile.SeedAsync();
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);
        await profile.Store.CommitAsync(host.NoteId, [], host.Ver, "delete");
        var holder = await profile.Databases.MoveToHolderAsync(database.Id);
        Assert.NotNull(await profile.Store.CaptureNoteAsync(holder!, "entry"));
        Assert.NotNull(await profile.Store.CaptureNoteAsync(host.NoteId, "page"));
        await profile.Store.PurgeNoteAsync("page");

        await profile.ImportAsync(package, policy);

        var deleted = (await profile.Databases.ListAsync()).Single(d => d.Id == database.Id);
        Assert.Equal(holder, deleted.HostNoteId);
        Assert.False(await profile.Databases.IsLiveAsync(database.Id));
    }

    [Theory]
    [InlineData(ImportConflictPolicy.KeepBoth)]
    [InlineData(ImportConflictPolicy.Skip)]
    [InlineData(ImportConflictPolicy.Replace)]
    public async Task A_page_whose_database_page_is_in_the_trash_arrives_with_its_rows_and_the_trashed_rows_stay(ImportConflictPolicy policy)
    {
        await using var profile = await Profile.CreateAsync();
        var (host, database) = await profile.SeedAsync();
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);
        var row = (await profile.Notes.GetNoteAsync("row-1"))!;
        row.Blocks = [new Block { Type = BlockType.Text, Spans = [InlineSpan.Plain("written after the export")] }];
        Assert.True((await profile.Notes.SaveNoteAsync(row)).IsSuccess);
        Assert.NotNull(await profile.Store.CaptureNoteAsync(host.NoteId, "page"));

        var import = await profile.ImportAsync(package, policy);

        Assert.Empty(import.Warnings);
        var arrived = Assert.Single(await profile.Databases.ListAsync(), d => d.Id != database.Id);
        Assert.True(await profile.Databases.IsLiveAsync(arrived.Id));
        Assert.Equal(["Row 0", "Row 1", "Row 2"], (await profile.Databases.ListRowsAsync(arrived.Id)).Select(r => r.Title));
        Assert.Equal(["row-0", "row-1", "row-2"], (await profile.Databases.ListRowsAsync(database.Id)).Select(r => r.NoteId));
        var kept = (await profile.Notes.GetNoteAsync("row-1"))!;
        Assert.Equal("written after the export", Assert.IsType<TextSpan>(Assert.Single(Assert.Single(kept.Blocks!).Spans!)).Text);
    }

    [Fact]
    public async Task Skip_does_not_turn_an_existing_page_into_a_row_of_a_new_database()
    {
        await using var source = await Profile.CreateAsync();
        var (host, database) = await source.SeedAsync();
        await using var package = new PackageFile();
        await source.ExportAsync(package, host.NoteId);

        await using var target = await Profile.CreateAsync();
        var local = NewNote("row-1", "My page");
        Assert.True((await target.Notes.SaveNoteAsync(local)).IsSuccess);
        var before = (await target.Notes.GetNoteAsync(local.NoteId))!;
        var import = await target.ImportAsync(package, ImportConflictPolicy.Skip);

        Assert.True(import.Success);
        var page = (await target.Notes.GetNoteAsync(local.NoteId))!;
        Assert.Equal((before.Title, before.ParentNoteId, before.FolderId, before.Ver),
            (page.Title, page.ParentNoteId, page.FolderId, page.Ver));
        Assert.Null(await target.Databases.GetRowAsync(local.NoteId));
        Assert.Equal(2, (await target.Databases.ListRowsAsync(database.Id)).Count);
        Assert.Contains(import.Warnings, warning => warning.Key == "PackageDatabaseRowsSkipped");
    }

    [Fact]
    public async Task Skip_leaves_a_database_that_is_already_here()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, _) = await profile.SeedAsync();
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);

        var import = await profile.ImportAsync(package, ImportConflictPolicy.Skip);

        Assert.Empty(import.Warnings);
        Assert.Single(await profile.Databases.ListAsync());
    }

    [Fact]
    public async Task A_database_id_hosted_by_another_note_here_is_never_taken_over()
    {
        await using var source = await Profile.CreateAsync();
        var (host, database) = await source.SeedAsync();
        await using var package = new PackageFile();
        await source.ExportAsync(package, host.NoteId);

        await using var target = await Profile.CreateAsync();
        var other = await target.SaveHostAsync("other-host", database.Id);
        Assert.True((await target.Databases.CreateAsync(NewDatabase(other.NoteId, database.Id), null, [])).IsSuccess);

        await target.ImportAsync(package, ImportConflictPolicy.Replace);

        var all = await target.Databases.ListAsync();
        Assert.Equal(2, all.Count);
        Assert.Equal(other.NoteId, all.Single(d => d.Id == database.Id).HostNoteId);
        Assert.Empty(await target.Databases.ListRowsAsync(database.Id));
        var arrived = all.Single(d => d.Id != database.Id);
        Assert.Equal(host.NoteId, arrived.HostNoteId);
        Assert.Equal(3, (await target.Databases.ListRowsAsync(arrived.Id)).Count);
    }

    [Fact]
    public async Task With_sync_on_the_notes_arrive_and_the_databases_are_skipped()
    {
        await using var source = await Profile.CreateAsync();
        var (host, _) = await source.SeedAsync();
        await using var package = new PackageFile();
        await source.ExportAsync(package, host.NoteId);

        await using var target = await Profile.CreateAsync(importOpen: false);
        var import = await target.ImportAsync(package, ImportConflictPolicy.KeepBoth);

        Assert.Contains(import.Warnings, w => w.Key == "PackageDatabasesSkipped");
        Assert.Empty(await target.Databases.ListAsync());
        Assert.NotNull(await target.Notes.GetNoteAsync(host.NoteId));
    }

    [Fact]
    public async Task Keep_both_with_sync_on_names_row_copies_like_other_notes()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, _) = await profile.SeedAsync();
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);
        profile.ImportOpen = false;

        var import = await profile.ImportAsync(package, ImportConflictPolicy.KeepBoth);

        Assert.Contains(import.Warnings, w => w.Key == "PackageDatabasesSkipped");
        var titles = (await profile.Notes.GetAllNoteSummariesAsync()).Select(n => n.Title).ToList();
        Assert.Contains("Row 0 (2)", titles);
        Assert.Contains("Row 2 (2)", titles);
    }

    [Fact]
    public async Task With_sync_off_the_databases_arrive()
    {
        await using var source = await Profile.CreateAsync();
        var (host, database) = await source.SeedAsync();
        await using var package = new PackageFile();
        await source.ExportAsync(package, host.NoteId);

        await using var target = await Profile.CreateAsync();
        var import = await target.ImportAsync(package, ImportConflictPolicy.KeepBoth);

        Assert.Empty(import.Warnings);
        Assert.Equal(database.Id, Assert.Single(await target.Databases.ListAsync()).Id);
        Assert.Equal(3, (await target.Databases.ListRowsAsync(database.Id)).Count);
    }

    [Fact]
    public async Task A_database_whose_host_lost_its_block_is_not_exported()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, _) = await profile.SeedAsync();
        host.Blocks = [];
        Assert.True((await profile.Notes.SaveNoteAsync(host)).IsSuccess);
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);

        await using var target = await Profile.CreateAsync();
        await target.ImportAsync(package, ImportConflictPolicy.KeepBoth);

        Assert.Empty(await target.Databases.ListAsync());
    }

    [Fact]
    public async Task A_row_moved_under_another_page_comes_back_under_its_host()
    {
        await using var source = await Profile.CreateAsync();
        var (host, database) = await source.SeedAsync();
        var elsewhere = new Note { NoteId = "elsewhere", Title = "Elsewhere" };
        Assert.True((await source.Notes.SaveNoteAsync(elsewhere)).IsSuccess);
        var moved = (await source.Notes.GetNoteAsync("row-2"))!;
        moved.ParentNoteId = elsewhere.NoteId;
        Assert.True((await source.Notes.SaveNoteAsync(moved)).IsSuccess);
        await using var package = new PackageFile();
        await source.ExportIdsAsync(package, [host.NoteId, "row-0", "row-1", "row-2"]);

        await using var target = await Profile.CreateAsync();
        var import = await target.ImportAsync(package, ImportConflictPolicy.KeepBoth);

        Assert.Empty(import.Warnings);
        Assert.Equal(3, (await target.Databases.ListRowsAsync(database.Id)).Count);
        var arrived = (await target.Notes.GetNoteAsync("row-2"))!;
        Assert.Equal(host.NoteId, arrived.ParentNoteId);
    }

    [Fact]
    public async Task A_package_without_databases_has_no_databases_payload()
    {
        await using var profile = await Profile.CreateAsync();
        Assert.True((await profile.Notes.SaveNoteAsync(new Note { NoteId = "plain", Title = "Plain" })).IsSuccess);
        await using var package = new PackageFile();
        await profile.ExportIdsAsync(package, ["plain"]);

        using var zip = System.IO.Compression.ZipFile.OpenRead(package.Path);
        Assert.DoesNotContain(zip.Entries, entry => entry.FullName.StartsWith("payloads/databases/", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_damaged_databases_payload_is_a_warning_and_the_notes_still_arrive()
    {
        await using var source = await Profile.CreateAsync();
        var (host, _) = await source.SeedAsync();
        await using var package = new PackageFile();
        await source.ExportAsync(package, host.NoteId);
        using (var zip = System.IO.Compression.ZipFile.Open(package.Path, System.IO.Compression.ZipArchiveMode.Update))
        {
            var name = zip.Entries.Single(entry => entry.FullName.EndsWith("databases.json", StringComparison.Ordinal)).FullName;
            zip.GetEntry(name)!.Delete();
            await using var writer = new StreamWriter(zip.CreateEntry(name).Open());
            await writer.WriteAsync("{ not json");
        }

        await using var target = await Profile.CreateAsync();
        var import = await target.ImportAsync(package, ImportConflictPolicy.KeepBoth);

        Assert.Contains(import.Warnings, w => w.Key == "DatabasesPayloadUnreadable");
        Assert.Empty(await target.Databases.ListAsync());
        Assert.NotNull(await target.Notes.GetNoteAsync(host.NoteId));
    }

    [Fact]
    public async Task A_database_that_cannot_be_read_does_not_stop_the_export_of_another_one()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, _) = await profile.SeedAsync();
        var broken = await profile.SaveHostAsync("broken", "db-2");
        Assert.True((await profile.Databases.CreateAsync(NewDatabase("broken", "db-2"), null, [])).IsSuccess);
        await profile.BreakViewsAsync("db-2");

        Assert.Equal(["db-1"], (await profile.Databases.ListAsync()).Select(database => database.Id));

        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);
        await using var target = await Profile.CreateAsync();
        Assert.True((await target.ImportAsync(package, ImportConflictPolicy.KeepBoth)).Success);
        Assert.Single(await target.Databases.ListAsync());

        await using var incomplete = new PackageFile();
        Assert.False(await profile.TryExportAsync(incomplete, broken.NoteId));
    }

    [Fact]
    public async Task A_replace_leaves_a_database_that_cannot_be_read_as_it_is()
    {
        await using var profile = await Profile.CreateAsync();
        var (host, _) = await profile.SeedAsync();
        await using var package = new PackageFile();
        await profile.ExportAsync(package, host.NoteId);
        await profile.BreakViewsAsync("db-1");

        var result = await profile.ImportAsync(package, ImportConflictPolicy.Replace);

        Assert.Contains(result.Warnings, warning => warning.Key == "DatabaseImportFailed");
        Assert.Equal(["db-1"], (await profile.Databases.ListHostNoteIdsAsync()).Keys);
        await Assert.ThrowsAsync<InvalidDataException>(() => profile.Databases.GetAsync("db-1"));
    }

    private sealed class Policy(Func<bool> open) : IDatabaseImportPolicy
    {
        public Task<bool> IsOpenAsync(CancellationToken cancellationToken = default) => Task.FromResult(open());
    }

    private sealed class Profile : IAsyncDisposable
    {
        private readonly string _directory;
        private readonly NotesMnemoFormatAdapter _adapter;

        private Profile(bool importOpen)
        {
            ImportOpen = importOpen;
            _directory = Path.Combine(Path.GetTempPath(), "mnemo-db-package-tests", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(_directory);
            DatabasePath = Path.Combine(_directory, "mnemo.db");
            var logger = new RecordingLogger();
            Store = new NoteCommitStore(logger, DatabasePath);
            Notes = new NoteService(new SqliteStorageProvider(logger, DatabasePath), Store, Store, Store);
            Databases = new DatabaseStore(Store, logger);
            var folders = new NoteFolderService(new LibraryStore(logger, DatabasePath));
            var images = new SharedImageStore(new ImageFileLocks(), logger, Path.Combine(_directory, "image-assets"));
            var handlers = new List<IMnemoPayloadHandler>
            {
                new NotesMnemoPayloadHandler(Notes, folders, images, Store, Databases, new Policy(() => ImportOpen)),
                new DatabasesMnemoPayloadHandler(Databases, new Policy(() => ImportOpen)),
            };
            _adapter = new NotesMnemoFormatAdapter(new MnemoPackageService(handlers, new MemorySettings(), new SilentLogger()));
        }

        public string DatabasePath { get; }

        /// <summary>Whether sync is off so a package may bring databases in.</summary>
        public bool ImportOpen { get; set; }

        public NoteCommitStore Store { get; }

        public NoteService Notes { get; }

        public DatabaseStore Databases { get; }

        public static async Task<Profile> CreateAsync(bool importOpen = true)
        {
            var profile = new Profile(importOpen);
            await profile.Databases.InitializeAsync();
            return profile;
        }

        public async Task<Note> SaveHostAsync(string noteId, string databaseId)
        {
            var host = new Note
            {
                NoteId = noteId,
                Title = "Host " + noteId,
                Blocks = [new Block { Type = BlockType.Database, Payload = new DatabasePayload(databaseId) }],
            };
            Assert.True((await Notes.SaveNoteAsync(host)).IsSuccess);
            return (await Notes.GetNoteAsync(noteId))!;
        }

        /// <summary>A host with a page database of three rows. The middle row has a status.</summary>
        public async Task<(Note Host, DatabaseRecord Database)> SeedAsync()
        {
            var host = await SaveHostAsync("host", "db-1");
            var rows = NewRows(3);
            rows[1] = rows[1] with { Values = CellValueCodec.DecodeValues("""{"k3m9x2ab":{"t":"status","v":"opt11111"}}""") };
            var created = await Databases.CreateAsync(NewDatabase(host.NoteId, "db-1"), null, rows);
            Assert.True(created.IsSuccess, created.ErrorMessage);
            return ((await Notes.GetNoteAsync(host.NoteId))!, created.Value!.Database);
        }

        public async Task ExportAsync(PackageFile package, string hostNoteId)
        {
            var summaries = await Notes.GetAllNoteSummariesAsync();
            var ids = summaries.Where(n => n.NoteId == hostNoteId || n.ParentNoteId == hostNoteId).Select(n => n.NoteId).ToList();
            var result = await _adapter.ExportAsync(new ImportExportRequest { FilePath = package.Path, Payload = new PackageSelection(ids, []) });
            Assert.True(result.Success, result.ErrorMessage);
        }

        /// <summary>Whether the export finished. It throws or answers a failure when it did not.</summary>
        public async Task<bool> TryExportAsync(PackageFile package, string noteId)
        {
            try
            {
                return (await _adapter.ExportAsync(new ImportExportRequest { FilePath = package.Path, Payload = new PackageSelection([noteId], []) })).Success;
            }
            catch (InvalidDataException)
            {
                return false;
            }
        }

        /// <summary>Stores views that are not JSON in a database.</summary>
        public async Task BreakViewsAsync(string databaseId)
        {
            await using var connection = new SqliteConnection($"Data Source={DatabasePath}");
            await connection.OpenAsync();
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = "UPDATE Databases SET ViewsJson = '[{' WHERE Id = $id";
            cmd.Parameters.AddWithValue("$id", databaseId);
            Assert.Equal(1, await cmd.ExecuteNonQueryAsync());
        }

        public async Task ExportIdsAsync(PackageFile package, IReadOnlyList<string> ids)
        {
            var result = await _adapter.ExportAsync(new ImportExportRequest { FilePath = package.Path, Payload = new PackageSelection(ids, []) });
            Assert.True(result.Success, result.ErrorMessage);
        }

        public Task<ImportExportResult> ImportAsync(PackageFile package, ImportConflictPolicy policy) =>
            _adapter.ImportAsync(new ImportExportRequest
            {
                FilePath = package.Path,
                Options = new Dictionary<string, object?> { [ImportExportOptionKeys.ConflictPolicy] = policy.ToString() },
            });

        public async ValueTask DisposeAsync()
        {
            await Store.DisposeAsync();
            SqliteTestPools.ClearPoolFor(DatabasePath);
            try
            {
                Directory.Delete(_directory, recursive: true);
            }
            catch (IOException)
            {
                // A scratch folder that outlives the run does not fail the test.
            }
        }
    }

    private sealed class PackageFile : IAsyncDisposable
    {
        public string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"mnemo-db-package-{Guid.NewGuid():N}.mnemo");

        public ValueTask DisposeAsync()
        {
            if (File.Exists(Path))
                File.Delete(Path);
            return ValueTask.CompletedTask;
        }
    }
}

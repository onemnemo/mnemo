using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Lifecycle;
using Mnemo.Host.Notes;
using Mnemo.Host.Transfer;
using Mnemo.Host.Tests.Trash;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Trash;
using LogLevel = Mnemo.Core.Enums.LogLevel;

namespace Mnemo.Host.Tests.Notes;

public sealed class NoteTransferImportTests : IAsyncDisposable
{
    private const string KnownFolder = "folder-biology";

    private readonly string _trashDbPath = Path.Combine(Path.GetTempPath(), $"mnemo_host_notes_{Guid.NewGuid():N}.db");
    private readonly WebApplication _app;
    private readonly RecordingCoordinator _transfer;
    private readonly RecordingLogger _logger = new();
    private readonly OneFolder _folders = new(KnownFolder);
    private readonly LibraryNotes _notes = new();
    private readonly TrashDatabase _trashDatabase;
    private HttpClient? _client;
    private bool _started;

    public NoteTransferImportTests()
    {
        var logger = _logger;
        _transfer = new RecordingCoordinator(_notes);
        _trashDatabase = new TrashDatabase(logger, _trashDbPath);

        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();

        builder.Services.AddSingleton<ILoggerService>(logger);
        builder.Services.AddSingleton<IImportExportCoordinator>(_transfer);
        builder.Services.AddSingleton<INoteFolderService>(_folders);
        builder.Services.AddSingleton<INoteSidMigrator>(new MigratedNotes());

        builder.Services.AddSingleton(new ExportGrants());
        builder.Services.AddSingleton<ISettingsService>(new MemorySettings());
        builder.Services.AddSingleton<INoteService>(_notes);

        builder.Services.AddSingleton(_trashDatabase);
        builder.Services.AddSingleton<ITrashStore>(new TrashStore(_trashDatabase));
        builder.Services.AddSingleton<IAssetCleanupStore>(new AssetCleanupStore(_trashDatabase));
        builder.Services.AddSingleton(new TrashSourceRegistry([]));
        builder.Services.AddSingleton<TrashMaintenance>();
        builder.Services.AddSingleton<ITrashMaintenance>(sp => sp.GetRequiredService<TrashMaintenance>());
        builder.Services.AddSingleton<AssetCleanupWorker>();
        builder.Services.AddSingleton<ITrashService>(sp => new TrashService(
            sp.GetRequiredService<ITrashStore>(),
            sp.GetRequiredService<TrashSourceRegistry>(),
            sp.GetRequiredService<ILoggerService>(),
            sp.GetRequiredService<ITrashMaintenance>()));

        _app = builder.Build();
        _app.MapNoteTransfer();
    }

    [Fact]
    public async Task AFolderNobodyHasIsRefusedBeforeAnyFileIsRead()
    {
        var client = await ClientAsync();

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { "never-staged" },
            conflictPolicy = "KeepBoth",
            targetFolderId = "not-a-folder",
        });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("unknown_folder", body.RootElement.GetProperty("error").GetString());
        Assert.Empty(_transfer.Imports);
    }

    [Fact]
    public async Task FiftyFilesFitOneRequestAndFiftyOneDoNot()
    {
        var client = await ClientAsync();
        var ids = Enumerable.Range(0, 51).Select(i => $"never-staged-{i}").ToArray();

        var fits = await client.PostAsJsonAsync("/api/notes/transfer/import", new { uploadIds = ids[..50] });
        Assert.Equal(HttpStatusCode.OK, fits.StatusCode);

        var over = await client.PostAsJsonAsync("/api/notes/transfer/import", new { uploadIds = ids });
        Assert.Equal(HttpStatusCode.BadRequest, over.StatusCode);
        using var body = JsonDocument.Parse(await over.Content.ReadAsStringAsync());
        Assert.Equal("too_many_files", body.RootElement.GetProperty("error").GetString());
    }

    [Fact]
    public async Task AOneNoteImportNamesTheNoteItCreatedSoTheAppCanOpenIt()
    {
        var client = await ClientAsync();
        _notes.Add("already-here");

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { Stage("One.md") },
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(_notes.Ids[^1], body.RootElement.GetProperty("openNoteId").GetString());
    }

    [Fact]
    public async Task AnImportOfSeveralNotesNamesNoneToOpen()
    {
        var client = await ClientAsync();

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { Stage("One.md"), Stage("Two.md") },
        });

        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(2, body.RootElement.GetProperty("importedNotes").GetInt32());
        Assert.Equal(JsonValueKind.Null, body.RootElement.GetProperty("openNoteId").ValueKind);
    }

    [Fact]
    public async Task AnImportThatReplacedANoteRatherThanAddingOneNamesNoneToOpen()
    {
        var client = await ClientAsync();
        _transfer.CreatesNotes = false;

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { Stage("One.md") },
            conflictPolicy = "Replace",
        });

        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(1, body.RootElement.GetProperty("importedNotes").GetInt32());
        Assert.Equal(JsonValueKind.Null, body.RootElement.GetProperty("openNoteId").ValueKind);
    }

    [Fact]
    public async Task AKnownFolderReachesTheAdapterAsTheImportsDestination()
    {
        var client = await ClientAsync();
        var uploadId = Stage("Biology.md");

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { uploadId },
            conflictPolicy = "KeepBoth",
            targetFolderId = KnownFolder,
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(1, body.RootElement.GetProperty("succeededFiles").GetInt32());

        var request = Assert.Single(_transfer.Imports);
        Assert.Equal(KnownFolder, request.Options[ImportExportOptionKeys.TargetFolderId]);
    }

    [Fact]
    public async Task AFolderPathFilesTheUploadInFoldersUnderTheDestination()
    {
        var client = await ClientAsync();
        var cells = Stage("Cells.md");
        var tissue = Stage("Tissue.md");
        var loose = Stage("Loose.md");

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { cells, tissue, loose },
            targetFolderId = KnownFolder,
            folderPaths = new Dictionary<string, string> { [cells] = "Vault/Cells ", [tissue] = "vault//cells" },
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var targets = _transfer.Imports.Select(r => (string)r.Options[ImportExportOptionKeys.TargetFolderId]!).ToList();
        Assert.Equal(3, targets.Count);
        Assert.Equal(targets[0], targets[1]);
        Assert.Equal(KnownFolder, targets[2]);
        var vault = Assert.Single(_folders.Folders, f => f.Name == "Vault");
        Assert.Equal(KnownFolder, vault.ParentId);
        Assert.Contains(_folders.Folders, f => f.FolderId == targets[0] && f.Name == "Cells" && f.ParentId == vault.FolderId);
    }

    [Fact]
    public async Task FolderPathsThatDifferOnlyInUnicodeFormShareOneFolder()
    {
        var client = await ClientAsync();
        var composed = Stage("Composed.md");
        var decomposed = Stage("Decomposed.md");

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { composed, decomposed },
            targetFolderId = KnownFolder,
            folderPaths = new Dictionary<string, string> { [composed] = "Caf\u00e9", [decomposed] = " CAFE\u0301 " },
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var targets = _transfer.Imports.Select(r => (string)r.Options[ImportExportOptionKeys.TargetFolderId]!).ToList();
        Assert.Equal(targets[0], targets[1]);
        Assert.Equal(1, _folders.Folders.Count(f => f.Name.Trim().Normalize(System.Text.NormalizationForm.FormC).Equals("café", StringComparison.OrdinalIgnoreCase)));
    }

    [Fact]
    public async Task NoFolderNamesNoDestinationSoTheImportLandsAtTheRoot()
    {
        var client = await ClientAsync();
        var uploadId = Stage("Cells.md");

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { uploadId },
            conflictPolicy = "KeepBoth",
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var request = Assert.Single(_transfer.Imports);
        Assert.False(request.Options.ContainsKey(ImportExportOptionKeys.TargetFolderId));
    }

    [Fact]
    public async Task EveryWarningTheAdapterReports_ReachesTheAppLog()
    {
        _transfer.Warnings =
        [
            TransferWarning.Of("NoteImportFailed", ("noteTitle", "a"), ("error", "boom")),
            TransferWarning.Of("NoteImportFailed", ("noteTitle", "b"), ("error", "boom")),
        ];
        var client = await ClientAsync();
        var uploadId = Stage("Warnings.md");

        var response = await client.PostAsJsonAsync("/api/notes/transfer/import", new
        {
            uploadIds = new[] { uploadId },
            conflictPolicy = "KeepBoth",
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var logged = Assert.Single(_logger.Entries, entry => entry.Category == "Notes.Transfer");
        Assert.Contains("noteTitle=a", logged.Message);
        Assert.Contains("noteTitle=b", logged.Message);
    }

    [Fact]
    public async Task APackageAnotherModuleStillReadsOutlivesTheNotesImport()
    {
        var client = await ClientAsync();
        var uploadId = Stage("Shared.md");
        Assert.True(TransferStagingStore.Claim(uploadId, "flashcards"));

        var described = await client.PostAsync($"/api/notes/transfer/uploads/{uploadId}/describe", null);
        Assert.Equal(HttpStatusCode.OK, described.StatusCode);
        using (var body = JsonDocument.Parse(await described.Content.ReadAsStringAsync()))
            Assert.Equal(uploadId, body.RootElement.GetProperty("uploadId").GetString());

        var imported = await client.PostAsJsonAsync("/api/notes/transfer/import", new { uploadIds = new[] { uploadId } });
        Assert.Equal(HttpStatusCode.OK, imported.StatusCode);
        Assert.NotNull(TransferStagingStore.ResolveUpload(uploadId));

        TransferStagingStore.Consume(uploadId, "flashcards");
        Assert.Null(TransferStagingStore.ResolveUpload(uploadId));
    }

    [Fact]
    public async Task DiscardingAPackageInNotesKeepsItForTheOtherModules()
    {
        var client = await ClientAsync();
        var uploadId = Stage("Shared.md");
        Assert.True(TransferStagingStore.Claim(uploadId, "mindmaps"));
        await client.PostAsync($"/api/notes/transfer/uploads/{uploadId}/describe", null);

        await client.DeleteAsync($"/api/notes/transfer/uploads/{uploadId}");
        Assert.NotNull(TransferStagingStore.ResolveUpload(uploadId));

        TransferStagingStore.Consume(uploadId, "mindmaps");
        Assert.Null(TransferStagingStore.ResolveUpload(uploadId));
    }

    [Fact]
    public async Task ANotesPreviewThatBreaksLeavesThePackageForTheOtherModules()
    {
        var client = await ClientAsync();
        var uploadId = Stage("Shared.md");
        Assert.True(TransferStagingStore.Claim(uploadId, "flashcards"));
        _transfer.PreviewThrows = true;

        // The test server passes the exception through where the app would answer 500.
        await Assert.ThrowsAsync<InvalidOperationException>(() => client.PostAsync($"/api/notes/transfer/uploads/{uploadId}/describe", null));

        Assert.NotNull(TransferStagingStore.ResolveUpload(uploadId));
        TransferStagingStore.Consume(uploadId, "flashcards");
        Assert.Null(TransferStagingStore.ResolveUpload(uploadId));
    }

    [Fact]
    public async Task DescribingAFileThatIsGoneIsNotFound()
    {
        var client = await ClientAsync();

        var response = await client.PostAsync($"/api/notes/transfer/uploads/{Guid.NewGuid():N}/describe", null);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private static string Stage(string fileName)
    {
        var (uploadId, path) = TransferStagingStore.CreateUpload(fileName);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, "# A note");
        return uploadId;
    }

    private async Task<HttpClient> ClientAsync()
    {
        if (_started)
            return _client!;

        await _app.StartAsync();
        _started = true;
        _client = _app.GetTestClient();

        await TrashStartup.StartAsync(_app.Services.GetRequiredService<TrashMaintenance>(), _trashDatabase);

        return _client;
    }

    public async ValueTask DisposeAsync()
    {
        _client?.Dispose();
        if (_started)
            await _app.StopAsync();
        await _app.DisposeAsync();
        await _trashDatabase.DisposeAsync();

        foreach (var suffix in new[] { "", "-wal", "-shm" })
        {
            try { File.Delete(_trashDbPath + suffix); }
            catch (IOException) { }
        }
    }

    private sealed class RecordingCoordinator(LibraryNotes notes) : IImportExportCoordinator
    {
        public List<ImportExportRequest> Imports { get; } = [];

        public bool CreatesNotes { get; set; } = true;

        public List<TransferWarning> Warnings { get; set; } = [];

        public IReadOnlyList<ImportExportCapability> GetCapabilities(string? contentType = null) =>
        [
            new ImportExportCapability
            {
                ContentType = "notes",
                FormatId = "notes.markdown",
                DisplayName = "Markdown (.md)",
                Extensions = [".md"],
                SupportsImport = true,
                SupportsExport = true,
            },
        ];

        public bool PreviewThrows { get; set; }

        public Task<Result<ImportExportPreview>> PreviewImportAsync(ImportExportRequest request, CancellationToken cancellationToken = default) =>
            PreviewThrows ? throw new InvalidOperationException("The preview broke.") : Task.FromResult(Result<ImportExportPreview>.Success(new ImportExportPreview
            {
                CanImport = true,
                ContentType = "notes",
                FormatId = "notes.markdown",
            }));

        public Task<Result<ImportExportResult>> ImportAsync(ImportExportRequest request, CancellationToken cancellationToken = default)
        {
            Imports.Add(request);
            if (CreatesNotes)
                notes.Add($"imported-{Imports.Count}");
            return Task.FromResult(Result<ImportExportResult>.Success(new ImportExportResult
            {
                Success = true,
                ContentType = "notes",
                FormatId = "notes.markdown",
                ProcessedCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase) { ["notes"] = 1 },
                Warnings = Warnings,
            }));
        }

        public Task<Result<ImportExportResult>> ExportAsync(ImportExportRequest request, CancellationToken cancellationToken = default) =>
            Task.FromResult(Result<ImportExportResult>.Failure("Export is not part of these tests."));
    }

    private sealed class LibraryNotes : INoteService
    {
        public List<string> Ids { get; } = [];

        public void Add(string id) => Ids.Add(id);

        public Task<IReadOnlyList<NoteSummary>> GetAllNoteSummariesAsync() =>
            Task.FromResult<IReadOnlyList<NoteSummary>>(Ids
                .Select(id => new NoteSummary(id, id, 1, id, null, null, 0, false, DateTime.UnixEpoch, DateTime.UnixEpoch, null, null, null, [], true))
                .ToList());

        public Task<IEnumerable<Note>> GetAllNotesAsync() => throw new NotSupportedException();
        public Task<int> GetNextNoteOrderAsync(string? folderId, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<Note?> GetNoteAsync(string noteId) => throw new NotSupportedException();
        public Task<Result> SaveNoteAsync(Note note) => throw new NotSupportedException();
        public Task<Result> DeleteNoteAsync(string noteId) => throw new NotSupportedException();
    }

    private sealed class OneFolder(string folderId) : INoteFolderService
    {
        public List<NoteFolder> Folders { get; } = [new NoteFolder { FolderId = folderId, Name = "Biology" }];

        public Task<IEnumerable<NoteFolder>> GetAllFoldersAsync() => Task.FromResult<IEnumerable<NoteFolder>>([.. Folders]);

        public Task<NoteFolder?> GetFolderAsync(string id) =>
            Task.FromResult(Folders.FirstOrDefault(folder => folder.FolderId == id));

        public Task<Result> SaveFolderIfUnchangedAsync(NoteFolder folder, NoteFolder? expected) => throw new NotSupportedException();

        public Task<Result> SaveFolderAsync(NoteFolder folder)
        {
            Folders.Add(folder);
            return Task.FromResult(Result.Success());
        }

        public Task<Result> DeleteFolderAsync(string id) => Task.FromResult(Result.Success());
    }

    private sealed class MigratedNotes : INoteSidMigrator
    {
        public bool IsComplete => true;

        public Task MigrateAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    private sealed class RecordingLogger : ILoggerService
    {
        public List<(string Category, string Message)> Entries { get; } = [];

        public void Log(LogLevel level, string category, string message, Exception? exception = null) =>
            Entries.Add((category, message));
    }

    private sealed class MemorySettings : ISettingsService
    {
        private readonly Dictionary<string, object?> _values = new(StringComparer.Ordinal);

        public event EventHandler<string>? SettingChanged;

        public Task<T> GetAsync<T>(string key, T defaultValue = default!) =>
            Task.FromResult(_values.TryGetValue(key, out var value) && value is T typed ? typed : defaultValue);

        public Task SetAsync<T>(string key, T value)
        {
            _values[key] = value;
            SettingChanged?.Invoke(this, key);
            return Task.CompletedTask;
        }

        public Task<bool> ExistsAsync(string key) =>
            Task.FromResult(_values.TryGetValue(key, out var value) && value is not null);
    }
}

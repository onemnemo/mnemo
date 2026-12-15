using System.Collections.Concurrent;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Events;
using Mnemo.Host.Library;
using Mnemo.Host.Notes;
using Mnemo.Host.Transfer;
using Mnemo.Infrastructure.Services.Databases.Import;
using Mnemo.Infrastructure.Services.Databases.Persistence;

namespace Mnemo.Host.Databases;

public sealed record CsvColumnDto(string Name, string Type);

public sealed record CsvUploadDto(string UploadId, string FileName, int RowCount, IReadOnlyList<CsvColumnDto> Columns, IReadOnlyList<string> Warnings);

public sealed record CsvImportRequestDto(string? UploadId, string? FolderId, string? Title);

public sealed record CsvImportedDto(string DatabaseId, string HostNoteId, int RowCount, IReadOnlyList<string> Warnings);

/// <summary>
/// The imports in progress by upload id. A run is registered when its file is uploaded. A cancel that arrives before
/// the import starts is then not lost.
/// </summary>
public sealed class CsvImportRuns
{
    private readonly ConcurrentDictionary<string, Run> _runs = new(StringComparer.Ordinal);

    /// <summary>
    /// A run that never started is removed after this long. The staged file is swept on the same schedule.
    /// </summary>
    private static readonly TimeSpan Lifetime = TimeSpan.FromHours(6);

    public sealed class Run
    {
        public CancellationTokenSource Cancel { get; } = new();

        public bool Started { get; set; }

        public DateTime RegisteredAt { get; } = DateTime.UtcNow;
    }

    public void Register(string uploadId)
    {
        var stale = DateTime.UtcNow - Lifetime;
        foreach (var (id, old) in _runs)
        {
            if (!old.Started && old.RegisteredAt < stale && _runs.TryRemove(id, out var removed))
                removed.Cancel.Dispose();
        }

        _runs[uploadId] = new Run();
    }

    /// <summary>
    /// Whether this host knows the upload id. Keeps a cancel from deleting the file of another import.
    /// </summary>
    public bool Knows(string uploadId) => _runs.ContainsKey(uploadId);

    /// <summary>The run to start, or null when it was cancelled or is already running.</summary>
    public Run? Begin(string uploadId)
    {
        var run = _runs.GetOrAdd(uploadId, _ => new Run());
        lock (run)
        {
            if (run.Started || run.Cancel.IsCancellationRequested)
                return null;
            run.Started = true;
            return run;
        }
    }

    public bool WasCancelled(string uploadId) =>
        _runs.TryGetValue(uploadId, out var run) && run.Cancel.IsCancellationRequested;

    /// <summary>
    /// Cancels a known run. Returns true when it is running because the import then cleans up itself. A run that has
    /// not started stays known as cancelled. An import that was already on its way then answers that it was
    /// cancelled.
    /// </summary>
    public bool Cancel(string uploadId)
    {
        if (!_runs.TryGetValue(uploadId, out var run))
            return false;
        lock (run)
        {
            // The import can end while this waits. Its token is gone then.
            if (!Knows(uploadId))
                return false;
            run.Cancel.Cancel();
            return run.Started;
        }
    }

    public void End(string uploadId)
    {
        if (!_runs.TryGetValue(uploadId, out var run))
            return;
        lock (run)
        {
            _runs.TryRemove(uploadId, out _);
            run.Cancel.Dispose();
        }
    }
}

/// <summary>
/// Makes a page database from a CSV file. The file is uploaded and read first so the dialog can show the columns and
/// their types. It is then imported in one transaction that a cancel rolls back.
/// </summary>
public static class DatabaseCsvImportEndpoints
{
    /// <summary>The largest CSV file that can be imported. The whole file is read into memory.</summary>
    public const long MaxFileBytes = 50L * 1024 * 1024;

    public const string ProgressEvent = "database-import-progress";

    private static readonly TimeSpan ProgressInterval = TimeSpan.FromMilliseconds(100);

    public static void MapDatabaseCsvImport(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/databases/import/csv/uploads", UploadAsync)
            .RequireNotesMigrated().RequireLibraryReady().RequireDatabaseCreation();
        endpoints.MapPost("/api/databases/import/csv", ImportAsync)
            .RequireNotesMigrated().RequireLibraryReady().RequireDatabaseCreation();
        endpoints.MapDelete("/api/databases/import/csv/{uploadId}", (string uploadId, CsvImportRuns runs) =>
        {
            if (!TransferStagingStore.IsValidStagingId(uploadId) || !runs.Knows(uploadId))
                return Results.NoContent();
            // A running import deletes its file when it stops. One that has not started never will.
            if (!runs.Cancel(uploadId))
                TransferStagingStore.DeleteUpload(uploadId);
            return Results.NoContent();
        });
    }

    private static async Task<IResult> UploadAsync(HttpRequest request, CsvImportRuns runs, CancellationToken cancellationToken)
    {
        if (!request.HasFormContentType)
            return Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload."));

        var sizeLimit = request.HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (sizeLimit is { IsReadOnly: false })
            sizeLimit.MaxRequestBodySize = MaxFileBytes + 1024 * 1024;

        IFormCollection form;
        try
        {
            form = await request
                .ReadFormAsync(new FormOptions { MultipartBodyLengthLimit = MaxFileBytes + 1024 * 1024 }, cancellationToken)
                .ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is BadHttpRequestException or InvalidDataException)
        {
            return TooLarge();
        }

        var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
        if (file is null || file.Length == 0)
            return Results.BadRequest(new ErrorDto("empty_upload", "No file was uploaded."));
        if (file.Length > MaxFileBytes)
            return TooLarge();

        TransferStagingStore.SweepStale();
        var (uploadId, path) = TransferStagingStore.CreateUpload(file.FileName);
        try
        {
            await using (var stream = File.Create(path))
                await file.CopyToAsync(stream, cancellationToken).ConfigureAwait(false);

            var table = await CsvTables.ReadAsync(await File.ReadAllBytesAsync(path, cancellationToken).ConfigureAwait(false), cancellationToken).ConfigureAwait(false);
            var columns = CsvDatabaseBuilder.Columns(table).Select(c => new CsvColumnDto(c.Name, c.Type)).ToList();
            runs.Register(uploadId);
            return Results.Ok(new CsvUploadDto(uploadId, file.FileName, table.Rows.Count, columns, table.Warnings));
        }
        catch (CsvTableException ex)
        {
            TransferStagingStore.DeleteUpload(uploadId);
            return Results.BadRequest(new ErrorDto(ex.Code, ex.Message));
        }
        catch
        {
            TransferStagingStore.DeleteUpload(uploadId);
            throw;
        }
    }

    private static async Task<IResult> ImportAsync(
        CsvImportRequestDto body,
        CsvImportRuns runs,
        IDatabaseStore databases,
        INoteService notes,
        INoteFolderService folderService,
        IAppEventPublisher events,
        CancellationToken requestAborted)
    {
        var uploadId = body.UploadId;
        if (TransferStagingStore.ResolveUpload(uploadId) is not { } path)
        {
            return uploadId is not null && runs.WasCancelled(uploadId)
                ? Cancelled()
                : Results.NotFound(new ErrorDto("unknown_upload", "The uploaded file is gone. Choose it again."));
        }

        var folderId = string.IsNullOrWhiteSpace(body.FolderId) ? null : body.FolderId;
        if (folderId is not null && (await folderService.GetAllFoldersAsync().ConfigureAwait(false)).All(f => f.FolderId != folderId))
            return Results.BadRequest(new ErrorDto("unknown_folder", $"No note folder '{folderId}'."));

        if (runs.Begin(uploadId!) is not { } run)
            return runs.WasCancelled(uploadId!) ? Cancelled() : Results.Conflict(new ErrorDto("import_running", "This file is already being imported."));

        using var linked = CancellationTokenSource.CreateLinkedTokenSource(requestAborted, run.Cancel.Token);
        var token = linked.Token;
        try
        {
            events.Publish(new AppEvent(ProgressEvent, new { importId = uploadId, phase = "reading", done = 0, total = 0 }));
            var table = await CsvTables.ReadAsync(await File.ReadAllBytesAsync(path, token).ConfigureAwait(false), token).ConfigureAwait(false);

            var existing = await notes.GetAllNoteSummariesAsync().ConfigureAwait(false);
            var title = string.IsNullOrWhiteSpace(body.Title) ? Path.GetFileNameWithoutExtension(path) : body.Title.Trim();
            if (title.Length > CsvDatabaseBuilder.MaxTitleLength)
                title = title[..CsvDatabaseBuilder.MaxTitleLength];
            var databaseId = Guid.NewGuid().ToString();
            var host = new Note
            {
                Title = title,
                FolderId = folderId,
                Order = NoteTree.NextNoteOrder(existing, folderId),
                Blocks =
                [
                    new Block
                    {
                        Type = BlockType.Database,
                        Payload = new DatabasePayload(databaseId),
                        Spans = [InlineSpan.Plain(string.Empty)],
                    },
                ],
            };
            var built = CsvDatabaseBuilder.Build(table, databaseId, host.NoteId, token);
            var total = built.Rows.Count + 1;
            var progress = new ThrottledProgress(done =>
                events.Publish(new AppEvent(ProgressEvent, new { importId = uploadId, phase = "writing", done, total })));

            var result = await databases.CreateAsync(built.Record, host, built.Rows, progress, token).ConfigureAwait(false);
            TransferStagingStore.DeleteUpload(uploadId);
            if (!result.IsSuccess)
                return Results.BadRequest(new ErrorDto("import_failed", result.ErrorMessage ?? "The database could not be made."));

            progress.Flush();
            return Results.Ok(new CsvImportedDto(databaseId, host.NoteId, built.Rows.Count, built.Warnings));
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            TransferStagingStore.DeleteUpload(uploadId);
            return Cancelled();
        }
        catch (CsvTableException ex)
        {
            TransferStagingStore.DeleteUpload(uploadId);
            return Results.BadRequest(new ErrorDto(ex.Code, ex.Message));
        }
        finally
        {
            runs.End(uploadId!);
        }
    }

    private static IResult TooLarge() =>
        Results.Json(
            new ErrorDto("csv_too_large", $"The file is larger than {MaxFileBytes / (1024 * 1024)} MB."),
            statusCode: StatusCodes.Status413PayloadTooLarge);

    private static IResult Cancelled() =>
        Results.Conflict(new ErrorDto("import_cancelled", "The import was cancelled."));

    /// <summary>
    /// Reports on the writer's thread at most every 100 ms. A 10,000-row import then sends tens of events instead of
    /// thousands.
    /// </summary>
    private sealed class ThrottledProgress(Action<int> report) : IProgress<int>
    {
        private long _last;
        private int _value;
        private int _sent = -1;

        public void Report(int value)
        {
            _value = value;
            var now = Environment.TickCount64;
            if (now - _last < ProgressInterval.TotalMilliseconds)
                return;
            _last = now;
            _sent = value;
            report(value);
        }

        /// <summary>Sends the last value when the throttle held it back.</summary>
        public void Flush()
        {
            if (_value != _sent)
            {
                _sent = _value;
                report(_value);
            }
        }
    }
}

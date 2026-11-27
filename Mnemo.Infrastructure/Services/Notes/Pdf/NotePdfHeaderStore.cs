using Mnemo.Core.Models.Notes;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Notes.Pdf;

/// <summary>
/// The header last used to export each note, kept as one settings value keyed by note id.
/// Gated because a settings write replaces the whole value, so two overlapping saves would lose one.
/// </summary>
public sealed class NotePdfHeaderStore : INotePdfHeaderStore
{
    /// <summary>Where the map is stored.</summary>
    public const string StorageKey = "Notes.PdfHeaders";

    private readonly ISettingsService _settings;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public NotePdfHeaderStore(ISettingsService settings)
    {
        _settings = settings;
    }

    public async Task<NotePdfHeader> GetAsync(string noteId, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(noteId))
            return NotePdfHeader.Empty;

        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var all = await LoadAsync().ConfigureAwait(false);
            return all.TryGetValue(noteId, out var header) && header is not null
                ? NotePdfHeader.Clean(header.Fields, header.SkipFirstPage)
                : NotePdfHeader.Empty;
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<NotePdfHeader> SetAsync(string noteId, NotePdfHeader header, CancellationToken ct = default)
    {
        var clean = NotePdfHeader.Clean(header.Fields, header.SkipFirstPage);
        if (string.IsNullOrWhiteSpace(noteId))
            return clean;

        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var all = await LoadAsync().ConfigureAwait(false);
            // Skip first page on its own prints nothing, so it is not worth an entry.
            if (clean.Fields.Count == 0)
            {
                if (!all.Remove(noteId))
                    return clean;
            }
            else
            {
                all[noteId] = clean;
            }
            await _settings.SetAsync(StorageKey, all).ConfigureAwait(false);
            return clean;
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task PruneAsync(Func<string, Task<bool>> exists, CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var all = await LoadAsync().ConfigureAwait(false);
            var gone = new List<string>();
            foreach (var noteId in all.Keys)
            {
                if (!await exists(noteId).ConfigureAwait(false))
                    gone.Add(noteId);
            }
            if (gone.Count == 0)
                return;

            foreach (var noteId in gone)
                all.Remove(noteId);
            await _settings.SetAsync(StorageKey, all).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>Caller must hold the gate. Read each time so a restored backup is seen.</summary>
    private async Task<Dictionary<string, NotePdfHeader>> LoadAsync()
    {
        var stored = await _settings
            .GetAsync<Dictionary<string, NotePdfHeader>?>(StorageKey, null)
            .ConfigureAwait(false);
        var all = new Dictionary<string, NotePdfHeader>(StringComparer.Ordinal);
        foreach (var (noteId, header) in stored ?? [])
        {
            if (header is not null)
                all[noteId] = header;
        }
        return all;
    }
}

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Library;
using Mnemo.Host.Trash;
using Mnemo.Infrastructure.Services.Library;

namespace Mnemo.Host.Notes;

/// <summary>The notes folder list. Folders are written through the shared library tree.</summary>
public static class NoteFolderEndpoints
{
    public static void MapNoteFolders(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/note-folders", async (INoteFolderService folders) =>
        {
            var all = await folders.GetAllFoldersAsync().ConfigureAwait(false);
            return all.Select(NoteFolderDto.FromModel).ToList();
        }).RequireNotesMigrated().RequireLibraryReady();
    }
}

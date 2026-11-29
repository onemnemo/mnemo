using System;
using System.Linq;
using System.Threading;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services.Proofing;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Proofing;

// Going back to the defaults deletes the entry so the map holds only notes someone chose.
internal static class ProofingNoteLanguageEndpoints
{
    internal static void MapProofingNoteLanguages(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/api/proofing/notes/{noteId}/languages", async (
            string noteId,
            IProofingService proofing,
            CancellationToken cancellationToken) =>
        {
            if (ProofingEndpoints.BadNoteIdOrNull(noteId) is { } invalid)
                return invalid;

            return await ProofingEndpoints.NoteLanguagesAsync(proofing, noteId, cancellationToken).ConfigureAwait(false);
        });

        endpoints.MapPut("/api/proofing/notes/{noteId}/languages", async (
            string noteId,
            ProofingNoteLanguagesRequestDto? body,
            INoteLanguageService noteLanguages,
            IProofingService proofing,
            IProofingEngineRegistry registry,
            CancellationToken cancellationToken) =>
        {
            if (ProofingEndpoints.BadNoteIdOrNull(noteId) is { } invalid)
                return invalid;

            var mode = body?.Mode ?? string.Empty;
            if (mode is not (NoteProofingMode.Default or NoteProofingMode.Custom or NoteProofingMode.Off))
            {
                return ProofingEndpoints.Refuse(
                    "proofing_mode_invalid",
                    "A note is checked in the default languages, in its own, or not at all.");
            }

            if (string.Equals(mode, NoteProofingMode.Default, StringComparison.Ordinal))
            {
                await noteLanguages.ClearAsync(noteId, cancellationToken).ConfigureAwait(false);
                return await ProofingEndpoints.NoteLanguagesAsync(proofing, noteId, cancellationToken).ConfigureAwait(false);
            }

            NoteLanguageEntry entry;
            if (string.Equals(mode, NoteProofingMode.Off, StringComparison.Ordinal))
            {
                // Off keeps no list since the menu only toggles between off and the defaults.
                entry = new NoteLanguageEntry(NoteProofingMode.Off, []);
            }
            else
            {
                var requested = body?.Languages ?? [];
                if (requested.Count == 0)
                {
                    return ProofingEndpoints.Refuse(
                        "proofing_language_required",
                        "A note checked in its own languages needs at least one.");
                }

                // Capped so a long request cannot drive unbounded lookups.
                var population = registry.Languages.Count;
                var capped = requested.Count > population
                    ? requested.Take(population).ToArray()
                    : requested;

                if (capped.Any(id => registry.Find(id) is null))
                {
                    return ProofingEndpoints.Refuse(
                        "proofing_language_unknown",
                        "A language must be one this machine can check.");
                }

                entry = new NoteLanguageEntry(NoteProofingMode.Custom, registry.Canonical(capped));
            }

            var stored = await noteLanguages.SetAsync(noteId, entry, cancellationToken).ConfigureAwait(false);
            if (!stored)
            {
                return ProofingEndpoints.Refuse(
                    "proofing_note_language_limit",
                    $"At most {noteLanguages.MaxNotes} notes may carry their own languages.",
                    StatusCodes.Status409Conflict);
            }

            return await ProofingEndpoints.NoteLanguagesAsync(proofing, noteId, cancellationToken).ConfigureAwait(false);
        });
    }
}

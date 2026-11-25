using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services.Proofing;

namespace Mnemo.Host.Proofing;

/// <summary>
/// Adding and removing the dictionaries a person brings from their own files.
/// <para>
/// The multipart body is read directly rather than bound as <c>IFormFile</c> so no antiforgery filter
/// is attached. Loopback binding plus the bearer token are the security boundary.
/// </para>
/// </summary>
internal static class ProofingDictionaryEndpoints
{
    // Two files at the manager's per-file limit, plus room for the multipart framing.
    private const long MaxRequestBytes = 2 * 30L * 1024 * 1024 + 1024 * 1024;

    internal static void MapProofingDictionaries(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/proofing/dictionaries", async (
            HttpRequest request,
            IProofingDictionaryManager dictionaries,
            CancellationToken cancellationToken) =>
        {
            if (!request.HasFormContentType)
            {
                return ProofingEndpoints.Refuse(
                    ProofingDictionaryError.Unreadable,
                    "Expected a multipart form with one .aff and one .dic file.");
            }

            // Kestrel caps a body at 30 MB by default, below what two dictionary files may add up to.
            var sizeLimit = request.HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>();
            if (sizeLimit is { IsReadOnly: false })
                sizeLimit.MaxRequestBodySize = MaxRequestBytes;

            // ReadFormAsync buffers the whole form, so the 30 MB cap is checked per file after buffering.
            // A file over it, or a body past the request limit, answers 413 and not unreadable.
            IFormCollection form;
            try
            {
                form = await request
                    .ReadFormAsync(new FormOptions { MultipartBodyLengthLimit = MaxRequestBytes }, cancellationToken)
                    .ConfigureAwait(false);
            }
            catch (BadHttpRequestException)
            {
                return TooLarge(dictionaries);
            }
            catch (InvalidDataException)
            {
                return ProofingEndpoints.Refuse(
                    ProofingDictionaryError.Unreadable,
                    "The upload is not a valid multipart form.");
            }

            if (form.Files.Any(f => f.Length > dictionaries.MaxFileBytes))
                return TooLarge(dictionaries);

            var uploads = new List<ProofingDictionaryUpload>(form.Files.Count);
            try
            {
                foreach (var file in form.Files)
                    uploads.Add(new ProofingDictionaryUpload(file.FileName, file.OpenReadStream()));

                var result = await dictionaries.ImportAsync(uploads, cancellationToken).ConfigureAwait(false);
                if (result.Language is { } language)
                    return Results.Json(ProofingEndpoints.ToDto(language), statusCode: StatusCodes.Status201Created);

                return result.Error switch
                {
                    ProofingDictionaryError.TooLarge => TooLarge(dictionaries),
                    ProofingDictionaryError.Exists => ProofingEndpoints.Refuse(
                        ProofingDictionaryError.Exists,
                        "That language is already provided by Windows or by a bundled dictionary.",
                        StatusCodes.Status409Conflict),
                    ProofingDictionaryError.Busy => ProofingEndpoints.Refuse(
                        ProofingDictionaryError.Busy,
                        BusyMessage,
                        StatusCodes.Status409Conflict),
                    _ => ProofingEndpoints.Refuse(
                        ProofingDictionaryError.Unreadable,
                        "The files are not a dictionary Mnemo can read."),
                };
            }
            finally
            {
                foreach (var upload in uploads)
                    await upload.Content.DisposeAsync().ConfigureAwait(false);
            }
        });

        endpoints.MapDelete("/api/proofing/dictionaries/{id}", async (
            string id,
            IProofingDictionaryManager dictionaries,
            CancellationToken cancellationToken) =>
        {
            var result = await dictionaries.DeleteAsync(id, cancellationToken).ConfigureAwait(false);
            if (result.Error is { } error)
                return ProofingEndpoints.Refuse(error, BusyMessage, StatusCodes.Status409Conflict);

            return result.Removed
                ? Results.NoContent()
                : ProofingEndpoints.Refuse(
                    "proofing_dictionary_not_found",
                    "No imported dictionary has that language.",
                    StatusCodes.Status404NotFound);
        });
    }

    private const string BusyMessage = "The dictionary folder is in use. Close anything that has its files open and try again.";

    private static IResult TooLarge(IProofingDictionaryManager dictionaries) =>
        ProofingEndpoints.Refuse(
            ProofingDictionaryError.TooLarge,
            $"A dictionary file is at most {dictionaries.MaxFileBytes / (1024 * 1024)} MB.",
            StatusCodes.Status413PayloadTooLarge);
}

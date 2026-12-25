using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Transfer;

/// <summary>Reads the one file of a multipart upload and stages it.</summary>
internal static class UploadedFile
{
    /// <summary>
    /// The uploaded file, or the refusal when the request has none. A request over <paramref name="maxRequestBytes"/>
    /// throws because each route answers that with its own error.
    /// </summary>
    public static async Task<(IFormFile? File, IResult? Refusal)> ReadAsync(HttpRequest request, long maxRequestBytes, CancellationToken cancellationToken)
    {
        if (!request.HasFormContentType)
            return (null, Results.BadRequest(new ErrorDto("invalid_upload", "Expected a multipart form upload.")));

        // Raised so an oversized upload reaches the size check instead of failing as a 500.
        var sizeLimit = request.HttpContext.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (sizeLimit is { IsReadOnly: false })
            sizeLimit.MaxRequestBodySize = maxRequestBytes;

        var form = await request
            .ReadFormAsync(new FormOptions { MultipartBodyLengthLimit = maxRequestBytes }, cancellationToken)
            .ConfigureAwait(false);
        var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
        return file is null || file.Length == 0
            ? (null, Results.BadRequest(new ErrorDto("empty_upload", "No file was uploaded.")))
            : (file, null);
    }

    /// <summary>Copies the file into a new staging folder. The folder is removed when the copy fails.</summary>
    public static async Task<(string UploadId, string Path)> StageAsync(IFormFile file, CancellationToken cancellationToken)
    {
        TransferStagingStore.SweepStale();
        var (uploadId, path) = TransferStagingStore.CreateUpload(file.FileName);
        try
        {
            await using var stream = File.Create(path);
            await file.CopyToAsync(stream, cancellationToken).ConfigureAwait(false);
        }
        catch
        {
            TransferStagingStore.DeleteUpload(uploadId);
            throw;
        }

        return (uploadId, path);
    }
}

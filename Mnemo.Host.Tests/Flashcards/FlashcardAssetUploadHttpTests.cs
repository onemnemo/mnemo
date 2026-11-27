using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.DependencyInjection;
using Mnemo.Host.Assets;
using Mnemo.Host.Contracts;
using Mnemo.Host.Flashcards;
using Mnemo.Host.Tests.Lifecycle;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services;
using Xunit;

namespace Mnemo.Host.Tests.Flashcards;

/// <summary>
/// The card attachment upload route. It runs three checks before it ever touches disk (form
/// shape, size, extension) and a fourth once the bytes are in hand: the file has to actually be
/// the image type its extension claims, the same signature sniff every other asset store in the
/// host applies. This needs its own data root, so it shares <see cref="DataRootCollection"/> with
/// <c>OpenFolderTests</c> rather than racing it.
/// </summary>
[Collection(DataRootCollection.Name)]
public sealed class FlashcardAssetUploadHttpTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task ANonMultipartBodyIsRefusedAsAnInvalidUpload()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.PostAsync("/api/flashcards/assets", new StringContent("not a form"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("invalid_upload", await ErrorCode(response));
    }

    [Fact]
    public async Task ABrokenMultipartBodyIsAnInvalidUploadNotAnOversizeOne()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var body = new StringContent("--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.png\"\r\n\r\nPNG", System.Text.Encoding.ASCII);
        body.Headers.ContentType = System.Net.Http.Headers.MediaTypeHeaderValue.Parse("multipart/form-data; boundary=b");

        var response = await h.Client.PostAsync("/api/flashcards/assets", body);

        Assert.NotEqual(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Equal("invalid_upload", await ErrorCode(response));
    }

    [Fact]
    public async Task AFormWithNoFileIsAnEmptyUpload()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        using var form = new MultipartFormDataContent();
        form.Add(new StringContent("not a file"), "note");

        var response = await h.Client.PostAsync("/api/flashcards/assets", form);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("empty_upload", await ErrorCode(response));
    }

    [Fact]
    public async Task AZeroLengthFileIsAnEmptyUpload()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await Upload(h, "empty.png", "image/png", []);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("empty_upload", await ErrorCode(response));
    }

    [Fact]
    public async Task ADisallowedExtensionIsAnUnsupportedImage()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await Upload(h, "notes.txt", "text/plain", [1, 2, 3, 4]);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("unsupported_image", await ErrorCode(response));
    }

    [Fact]
    public async Task BytesThatDoNotMatchTheClaimedExtensionAreAnUnsupportedImage()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        // A jpeg header wearing a .png name: the extension alone would pass, the signature will not.
        byte[] jpegHeader = [0xFF, 0xD8, 0xFF, 0xE1, 0, 0, 0, 0, 0, 0, 0, 0];

        var response = await Upload(h, "disguised.png", "image/png", jpegHeader);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("unsupported_image", await ErrorCode(response));
        var shared = MnemoAppPaths.GetImageAssetsDirectory();
        Assert.Empty(Directory.Exists(shared) ? Directory.GetFiles(shared) : []);
    }

    [Fact]
    public async Task AFileOverTheLimitIsRefusedWithTheFriendlyError()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var oversize = new byte[(int)FlashcardAssetStore.MaxFileBytes + 1];

        var response = await Upload(h, "scan.png", "image/png", oversize);

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Equal("file_too_large", await ErrorCode(response));
    }

    [Fact]
    public async Task TheRequestBodyCapSitsJustAboveTheFileLimitSoAnOversizeFileReachesTheHandler()
    {
        var feature = new RecordingBodySizeFeature();
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        builder.Services.AddSingleton(TestImages.Store());
        await using var app = builder.Build();
        app.Use((context, next) =>
        {
            context.Features.Set<IHttpMaxRequestBodySizeFeature>(feature);
            return next(context);
        });
        app.MapFlashcardAssets();
        await app.StartAsync();

        await app.GetTestClient().PostAsync("/api/flashcards/assets", new StringContent("not a form"));

        Assert.True(feature.MaxRequestBodySize > FlashcardAssetStore.MaxFileBytes);
        Assert.True(feature.MaxRequestBodySize < 30_000_000, "Kestrel's own default cap is 30 MB; the endpoint sets its own.");
        await app.StopAsync();
    }

    [Fact]
    public async Task AGenuinePngRoundTripsAndIsServedBackByItsAssetId()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];

        var response = await Upload(h, "diagram.png", "image/png", png);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var asset = JsonSerializer.Deserialize<CardAssetDto>(await response.Content.ReadAsStringAsync(), Json)!;
        Assert.Equal("diagram.png", asset.DisplayName);
        Assert.Equal(png.Length, asset.SizeBytes);

        var served = await h.Client.GetAsync($"/api/flashcards/assets/{asset.AssetId}");
        Assert.Equal(HttpStatusCode.OK, served.StatusCode);
        Assert.Equal(png, await served.Content.ReadAsByteArrayAsync());
    }

    private const string HostileSvg = """
        <?xml version="1.0"?>
        <!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://evil.test/svg11.dtd">
        <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20" onload="alert('onload')">
          <script>alert('script')</script>
          <foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">foreign</div></foreignObject>
          <a xlink:href="http://evil.test/click"><rect width="5" height="5" fill="url(http://evil.test/fill)"/></a>
          <circle id="drawn" cx="5" cy="5" r="2"/>
          <image href="http://evil.test/pixel.png"/>
        </svg>
        """;

    [Fact]
    public async Task AnSvgIsCleanedOnTheWayInAndServedWithTheLockdownHeaders()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var asset = await ReadAsset(await Upload(h, "plan.svg", "image/svg+xml", System.Text.Encoding.UTF8.GetBytes(HostileSvg)));

        Assert.EndsWith(".svg", asset.AssetId);
        var stored = await File.ReadAllTextAsync(Path.Combine(MnemoAppPaths.GetImageAssetsDirectory(), asset.AssetId));
        foreach (var payload in new[] { "script", "alert", "onload", "foreign", "evil.test", "<image", "DOCTYPE" })
            Assert.DoesNotContain(payload, stored, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("id=\"drawn\"", stored);
        Assert.Single(Directory.GetFiles(MnemoAppPaths.GetImageAssetsDirectory()));

        var served = await h.Client.GetAsync($"/api/flashcards/assets/{asset.AssetId}");
        Assert.Equal(HttpStatusCode.OK, served.StatusCode);
        Assert.Equal("image/svg+xml", served.Content.Headers.ContentType?.MediaType);
        Assert.Equal("default-src 'none'; style-src 'unsafe-inline'; img-src data:", Assert.Single(served.Headers.GetValues("Content-Security-Policy")));
        Assert.Equal("nosniff", Assert.Single(served.Headers.GetValues("X-Content-Type-Options")));
        Assert.Equal(stored, await served.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task AnSvgThatDeclaresAnEntityIsRefusedAndNothingReachesDisk()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var svg = "<?xml version=\"1.0\"?><!DOCTYPE svg [<!ENTITY x \"boom\">]><svg xmlns=\"http://www.w3.org/2000/svg\"><text>&x;</text></svg>";

        var response = await Upload(h, "bomb.svg", "image/svg+xml", System.Text.Encoding.UTF8.GetBytes(svg));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("unsupported_image", await ErrorCode(response));
        var shared = MnemoAppPaths.GetImageAssetsDirectory();
        Assert.Empty(Directory.Exists(shared) ? Directory.GetFiles(shared) : []);
    }

    [Fact]
    public async Task AnSvgWearingAPngNameIsRefused()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await Upload(h, "disguised.png", "image/png", System.Text.Encoding.UTF8.GetBytes(HostileSvg));

        Assert.Equal("unsupported_image", await ErrorCode(response));
        var shared = MnemoAppPaths.GetImageAssetsDirectory();
        Assert.Empty(Directory.Exists(shared) ? Directory.GetFiles(shared) : []);
    }

    [Fact]
    public async Task IdenticalUploadsShareOneFile()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 7, 0, 0, 0];

        var first = await ReadAsset(await Upload(h, "a.png", "image/png", png));
        var second = await ReadAsset(await Upload(h, "b.png", "image/png", png));

        Assert.Equal(first.AssetId, second.AssetId);
        Assert.Single(Directory.GetFiles(MnemoAppPaths.GetImageAssetsDirectory()));
    }

    [Fact]
    public async Task AnAttachmentInTheLegacyImagesDirectoryIsStillServed()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var legacy = MnemoAppPaths.GetImagesDirectory();
        Directory.CreateDirectory(legacy);
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 8];
        File.WriteAllBytes(Path.Combine(legacy, "0123456789abcdef0123456789abcdef.png"), png);

        var served = await h.Client.GetAsync("/api/flashcards/assets/0123456789abcdef0123456789abcdef.png");

        Assert.Equal(HttpStatusCode.OK, served.StatusCode);
        Assert.Equal(png, await served.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task AnUnknownAssetIdIsA404()
    {
        using var root = new TemporaryDataRoot();
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();

        var response = await h.Client.GetAsync("/api/flashcards/assets/does-not-exist.png");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private sealed class RecordingBodySizeFeature : IHttpMaxRequestBodySizeFeature
    {
        public bool IsReadOnly => false;

        public long? MaxRequestBodySize { get; set; } = 30_000_000;
    }

    private static async Task<CardAssetDto> ReadAsset(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return JsonSerializer.Deserialize<CardAssetDto>(await response.Content.ReadAsStringAsync(), Json)!;
    }

    private static async Task<HttpResponseMessage> Upload(FlashcardHttpHarness h, string fileName, string contentType, byte[] bytes)
    {
        using var form = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(bytes);
        fileContent.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(contentType);
        form.Add(fileContent, "file", fileName);
        return await h.Client.PostAsync("/api/flashcards/assets", form);
    }

    private static async Task<string> ErrorCode(HttpResponseMessage response) =>
        JsonSerializer.Deserialize<ErrorDto>(await response.Content.ReadAsStringAsync(), Json)!.Error;

    /// <summary>
    /// Points the app's data root, and so the flashcard images directory, at a scratch
    /// directory for the test's lifetime. Same shape as <c>OpenFolderTests</c>' own helper;
    /// duplicated rather than shared because that one is private to its file.
    /// </summary>
    internal sealed class TemporaryDataRoot : IDisposable
    {
        private readonly string? _previous;

        public TemporaryDataRoot()
        {
            Path = System.IO.Path.GetFullPath(
                System.IO.Path.Combine(System.IO.Path.GetTempPath(), "mnemo-fc-assets-" + Guid.NewGuid().ToString("n")));
            Directory.CreateDirectory(Path);

            _previous = Environment.GetEnvironmentVariable(MnemoAppPaths.DataDirEnvironmentVariable);
            Environment.SetEnvironmentVariable(MnemoAppPaths.DataDirEnvironmentVariable, Path);
        }

        public string Path { get; }

        public void Dispose()
        {
            Environment.SetEnvironmentVariable(MnemoAppPaths.DataDirEnvironmentVariable, _previous);
            try
            {
                Directory.Delete(Path, recursive: true);
            }
            catch (IOException)
            {
                // A leftover temp directory is not worth failing a green test over.
            }
        }
    }
}

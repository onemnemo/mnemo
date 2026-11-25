using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Proofing;
using Mnemo.Core.Services.Proofing;
using Mnemo.Host.Contracts;
using Mnemo.Infrastructure.Modules.Proofing;
using Xunit;

namespace Mnemo.Host.Tests.Proofing;

public sealed class ProofingDictionaryEndpointTests : IDisposable
{
    private const string DictionariesUrl = "/api/proofing/dictionaries";

    private readonly string _data = Path.Combine(Path.GetTempPath(), $"mnemo_dict_{Guid.NewGuid():N}");

    public ProofingDictionaryEndpointTests() => Directory.CreateDirectory(_data);

    public void Dispose() => Directory.Delete(_data, recursive: true);

    private Task<ProofingHttpHarness> Host() => new ProofingHttpHarness(dataRoot: _data).StartAsync();

    private static byte[] Affix() => Encoding.UTF8.GetBytes("SET UTF-8\n");

    private static byte[] Words(params string[] words) =>
        Encoding.UTF8.GetBytes($"{words.Length}\n{string.Join("\n", words)}\n");

    private static MultipartFormDataContent Form(params (string Name, byte[] Bytes)[] files)
    {
        var form = new MultipartFormDataContent();
        foreach (var (name, bytes) in files)
            form.Add(new ByteArrayContent(bytes), "files", name);

        return form;
    }

    /// <summary>An engine that serves Norwegian and English the way the Windows checker would.</summary>
    private sealed class WindowsStandIn : IProofingEngine
    {
        public string Id => "windows-stand-in";

        public IReadOnlyList<string> Languages => ["en-US", "nb-NO"];

        public bool IsReady(string language) => true;

        public bool HasFailed(string language) => false;

        public int Priority(string language) => 200;

        public string SourceOf(string language) => ProofingLanguageSource.System;

        public ValueTask<IReadOnlyList<ProofingIssue>> CheckAsync(string language, string text, CancellationToken ct) =>
            ValueTask.FromResult<IReadOnlyList<ProofingIssue>>([]);

        public ValueTask<IReadOnlyList<ProofingFix>> SuggestAsync(
            string language,
            ProofingIssue issue,
            string text,
            CancellationToken ct) =>
            ValueTask.FromResult<IReadOnlyList<ProofingFix>>([]);
    }

    private static Task<HttpResponseMessage> Import(ProofingHttpHarness host, string stem, params string[] words) =>
        host.Client.PostAsync(DictionariesUrl, Form(($"{stem}.aff", Affix()), ($"{stem}.dic", Words(words))));

    private static async Task<string> ErrorCode(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<ErrorDto>())!.Error;

    private static Task<ProofingStatusDto?> Status(ProofingHttpHarness host) =>
        host.Client.GetFromJsonAsync<ProofingStatusDto>("/api/proofing/status");

    [Fact]
    public async Task AGoodPairIsKeptListedAndAddedToTheActiveLanguages()
    {
        await using var host = await Host();

        var response = await Import(host, "de_DE", "hallo", "welt");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var language = (await response.Content.ReadFromJsonAsync<ProofingLanguageDto>())!;
        Assert.Equal("de-DE", language.Id);
        Assert.Equal("imported", language.Source);
        Assert.True(language.Removable);
        Assert.True(language.Installed);
        Assert.Equal("ready", language.State);

        var status = (await Status(host))!;
        Assert.Equal(["en-US", "de-DE"], status.Active);
        Assert.Contains(status.Languages, l => l.Id == "de-DE" && l.Source == "imported");
        Assert.True(File.Exists(Path.Combine(_data, "Dictionaries", "de-DE", "de-DE.dic")));
        Assert.Empty(Directory.EnumerateDirectories(Path.Combine(_data, "Dictionaries", ".staging")));

        var check = await host.Client.PostAsJsonAsync("/api/proofing/check", new
        {
            languages = new[] { "de-DE" },
            paragraphs = new[] { new { id = "a", text = "hallo xyzzy" } },
        });
        var body = (await check.Content.ReadFromJsonAsync<ProofingCheckResponseDto>())!;
        Assert.Equal("xyzzy", Assert.Single(body.Paragraphs[0].Issues).Text);
    }

    [Fact]
    public async Task TheLanguageIdIgnoresTheTrailingPartOfTheStem()
    {
        await using var host = await Host();

        var response = await Import(host, "de_DE_frami", "hallo");

        Assert.Equal("de-DE", (await response.Content.ReadFromJsonAsync<ProofingLanguageDto>())!.Id);
    }

    [Theory]
    [InlineData("hunspell")]
    [InlineData("..")]
    [InlineData("zz_ZZ")]
    public async Task AStemThatNamesNoLanguageIs400(string stem)
    {
        await using var host = await Host();

        var response = await Import(host, stem, "hallo");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("proofing_dictionary_unreadable", await ErrorCode(response));
    }

    [Fact]
    public async Task FilesThatAreNotOneAffixAndOneWordListAre400()
    {
        await using var host = await Host();

        var archive = await host.Client.PostAsync(DictionariesUrl, Form(("nb_NO.zip", Affix())));
        var lone = await host.Client.PostAsync(DictionariesUrl, Form(("nb_NO.dic", Words("hallo"))));
        var mismatched = await host.Client.PostAsync(
            DictionariesUrl, Form(("nb_NO.aff", Affix()), ("de_DE.dic", Words("hallo"))));
        var none = await host.Client.PostAsync(DictionariesUrl, Form());

        foreach (var response in new[] { archive, lone, mismatched, none })
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal("proofing_dictionary_unreadable", await ErrorCode(response));
        }
    }

    [Fact]
    public async Task AWordListHunspellCannotUseIs400AndLeavesNothingBehind()
    {
        await using var host = await Host();

        var response = await host.Client.PostAsync(
            DictionariesUrl, Form(("nb_NO.aff", Affix()), ("nb_NO.dic", Array.Empty<byte>())));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(Directory.Exists(Path.Combine(_data, "Dictionaries", "nb-NO")));
        Assert.DoesNotContain((await Status(host))!.Languages, l => l.Id == "nb-NO");
    }

    [Fact]
    public async Task AFileOverThirtyMegabytesIs413()
    {
        await using var host = await Host();
        var oversize = new byte[30 * 1024 * 1024 + 1];

        var response = await host.Client.PostAsync(
            DictionariesUrl, Form(("nb_NO.aff", Affix()), ("nb_NO.dic", oversize)));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.Equal("proofing_dictionary_too_large", await ErrorCode(response));
        Assert.False(Directory.Exists(Path.Combine(_data, "Dictionaries", "nb-NO")));
    }

    [Fact]
    public async Task ALanguageABundledDictionaryServesIs409()
    {
        await using var host = await Host();

        var response = await Import(host, "en_US", "hallo");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("proofing_dictionary_exists", await ErrorCode(response));
        Assert.Equal("bundled", (await Status(host))!.Languages.Single(l => l.Id == "en-US").Source);
    }

    [Fact]
    public async Task ALanguageWindowsServesIs409()
    {
        await using var host = await new ProofingHttpHarness(new WindowsStandIn(), dataRoot: _data).StartAsync();

        var response = await Import(host, "nb_NO", "hallo");

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal("proofing_dictionary_exists", await ErrorCode(response));
        Assert.False(Directory.Exists(Path.Combine(_data, "Dictionaries", "nb-NO")));
    }

    [Fact]
    public async Task ImportingAnImportedLanguageAgainReplacesItAndChangesTheRevision()
    {
        await using var host = await Host();
        await Import(host, "nb_NO", "hallo");
        var first = (await Status(host))!.Languages.Single(l => l.Id == "nb-NO");

        var replaced = await Import(host, "nb_NO", "verden");
        Assert.Equal(HttpStatusCode.Created, replaced.StatusCode);

        var second = (await Status(host))!.Languages.Single(l => l.Id == "nb-NO");
        Assert.NotEqual(first.Revision, second.Revision);
        Assert.Equal(["en-US", "nb-NO"], (await Status(host))!.Active);

        var check = await host.Client.PostAsJsonAsync("/api/proofing/check", new
        {
            languages = new[] { "nb-NO" },
            paragraphs = new[] { new { id = "a", text = "hallo verden" } },
        });
        var body = (await check.Content.ReadFromJsonAsync<ProofingCheckResponseDto>())!;
        Assert.Equal("hallo", Assert.Single(body.Paragraphs[0].Issues).Text);
    }

    [Fact]
    public async Task DeletingAnImportedDictionaryRemovesItsFilesLanguageAndNoteChoices()
    {
        await using var host = await Host();
        await Import(host, "nb_NO", "hallo");
        var onlyNorwegian = Guid.NewGuid().ToString();
        var both = Guid.NewGuid().ToString();
        var off = Guid.NewGuid().ToString();
        await host.Client.PutAsJsonAsync($"/api/proofing/notes/{onlyNorwegian}/languages", new { mode = "custom", languages = new[] { "nb-NO" } });
        await host.Client.PutAsJsonAsync($"/api/proofing/notes/{both}/languages", new { mode = "custom", languages = new[] { "nb-NO", "en-US" } });
        await host.Client.PutAsJsonAsync($"/api/proofing/notes/{off}/languages", new { mode = "off" });

        var response = await host.Client.DeleteAsync($"{DictionariesUrl}/nb-NO");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.False(Directory.Exists(Path.Combine(_data, "Dictionaries", "nb-NO")));
        var status = (await Status(host))!;
        Assert.Equal(["en-US"], status.Active);
        Assert.DoesNotContain(status.Languages, l => l.Id == "nb-NO");
        Assert.Equal(["en-US"], await host.Settings.GetAsync<string[]?>(ProofingService.LanguagesKey, null));

        var notes = (Func<string, Task<NoteProofingDto?>>)(id =>
            host.Client.GetFromJsonAsync<NoteProofingDto>($"/api/proofing/notes/{id}/languages"));
        Assert.Equal("default", (await notes(onlyNorwegian))!.Mode);
        var remaining = (await notes(both))!;
        Assert.Equal("custom", remaining.Mode);
        Assert.Equal(["en-US"], remaining.Languages);
        Assert.Equal("off", (await notes(off))!.Mode);
    }

    [Fact]
    public async Task DeletingADictionaryWhoseFolderIsLockedIs409AndKeepsIt()
    {
        if (!OperatingSystem.IsWindows())
            return;

        await using var host = await Host();
        await Import(host, "nb_NO", "hallo");
        var words = Path.Combine(_data, "Dictionaries", "nb-NO", "nb-NO.dic");

        using (new FileStream(words, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            var response = await host.Client.DeleteAsync($"{DictionariesUrl}/nb-NO");

            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Equal("proofing_dictionary_busy", await ErrorCode(response));
        }

        Assert.True(File.Exists(words));
        var status = (await Status(host))!;
        Assert.Contains(status.Languages, l => l.Id == "nb-NO" && l.Source == "imported");
        Assert.Contains("nb-NO", status.Active);
    }

    [Fact]
    public async Task DeletingALanguageThatIsNotImportedIs404()
    {
        await using var host = await Host();

        var bundled = await host.Client.DeleteAsync($"{DictionariesUrl}/en-US");
        var unknown = await host.Client.DeleteAsync($"{DictionariesUrl}/nb-NO");
        var traversal = await host.Client.DeleteAsync($"{DictionariesUrl}/..%2F..");

        Assert.Equal(HttpStatusCode.NotFound, bundled.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, traversal.StatusCode);
        Assert.Contains((await Status(host))!.Languages, l => l.Id == "en-US");
    }

    [Fact]
    public async Task TwoImportsAtOnceBothEndUpActive()
    {
        await using var host = await Host();

        var results = await Task.WhenAll(Import(host, "nb_NO", "hallo"), Import(host, "de_DE", "welt"));

        Assert.All(results, r => Assert.Equal(HttpStatusCode.Created, r.StatusCode));
        Assert.Equal(["de-DE", "en-US", "nb-NO"], (await Status(host))!.Active.Order());
    }
}

using System;
using System.Collections.Concurrent;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Services;
using Mnemo.Host.Lifecycle;
using LogLevel = Mnemo.Core.Enums.LogLevel;

namespace Mnemo.Host.Tests.Lifecycle;

public sealed class ExportFileHttpTests : IAsyncDisposable
{
    private readonly string _folder = Directory.CreateTempSubdirectory("mnemo-export-http").FullName;
    private readonly WebApplication _app;

    private ExportGrants Grants { get; } = new();
    private HttpClient? _client;
    private bool _started;

    public ExportFileHttpTests()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();

        builder.Services.AddSingleton<ILoggerService>(new SilentLogger());
        builder.Services.AddSingleton<ISettingsService>(new MemorySettings());
        builder.Services.AddSingleton<NativeFileDialogs>();
        builder.Services.AddSingleton(Grants);

        _app = builder.Build();
        _app.MapExportFile();
    }

    private async Task<HttpClient> ClientAsync()
    {
        if (!_started)
        {
            await _app.StartAsync();
            _started = true;
        }
        return _client ??= _app.GetTestClient();
    }

    private static MultipartFormDataContent Upload(string grant, byte[] bytes, string fileName)
    {
        var form = new MultipartFormDataContent { { new StringContent(grant), "grant" } };
        form.Add(new ByteArrayContent(bytes), "file", fileName);
        return form;
    }

    private string GrantFor(string fullPath) =>
        Grants.Issue(new ExportTarget(Path.GetDirectoryName(fullPath)!, fullPath));

    [Fact]
    public async Task WritesTheBytesToTheGrantedPathAndReportsIt()
    {
        var target = Path.Combine(_folder, "deck.mnemo");
        var bytes = new byte[256];
        for (var i = 0; i < bytes.Length; i += 1)
            bytes[i] = (byte)i;

        var client = await ClientAsync();
        var response = await client.PostAsync("/api/app/export-file", Upload(GrantFor(target), bytes, "deck.mnemo"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains(target.Replace("\\", "\\\\"), await response.Content.ReadAsStringAsync());
        Assert.True(File.Exists(target));
        Assert.Equal(bytes, await File.ReadAllBytesAsync(target));
    }

    [Fact]
    public async Task WritesTextAsTheBytesItWasGivenRatherThanReencodingIt()
    {
        var target = Path.Combine(_folder, "notes.md");
        var bytes = System.Text.Encoding.UTF8.GetBytes("# 見出し\n\nAccents: éàü\n");

        var client = await ClientAsync();
        var response = await client.PostAsync("/api/app/export-file", Upload(GrantFor(target), bytes, "notes.md"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(bytes, await File.ReadAllBytesAsync(target));
    }

    [Fact]
    public async Task CarriesAPayloadFarPastAnyJsonBodyLimit()
    {
        var target = Path.Combine(_folder, "collection.mnemo");
        var bytes = new byte[48 * 1024 * 1024];
        Random.Shared.NextBytes(bytes);

        var client = await ClientAsync();
        var response = await client.PostAsync("/api/app/export-file", Upload(GrantFor(target), bytes, "collection.mnemo"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(bytes.Length, new FileInfo(target).Length);
        Assert.Equal(bytes, await File.ReadAllBytesAsync(target));
    }

    [Fact]
    public async Task RemembersTheFolderOnlyOnceSomethingLandedInIt()
    {
        var settings = _app.Services.GetRequiredService<ISettingsService>();
        var target = Path.Combine(_folder, "deck.mnemo");

        var client = await ClientAsync();
        await client.PostAsync("/api/app/export-file", Upload(GrantFor(target), [1], "deck.mnemo"));

        Assert.Equal([_folder], await settings.GetAsync<string[]>(ExportFolders.SettingKey, []));
    }

    [Fact]
    public async Task RefusesAWriteThatCarriesNoGrant()
    {
        var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent([1]), "file", "deck.mnemo");

        var client = await ClientAsync();
        var response = await client.PostAsync("/api/app/export-file", form);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("unknown_grant", await response.Content.ReadAsStringAsync());
        Assert.Empty(Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task IgnoresAPathInTheBodyBecauseNothingReadsOne()
    {
        var granted = Path.Combine(_folder, "granted.mnemo");
        var elsewhere = Path.Combine(_folder, "elsewhere.desktop");

        var form = new MultipartFormDataContent
        {
            { new StringContent(GrantFor(granted)), "grant" },
            { new StringContent(elsewhere), "path" },
        };
        form.Add(new ByteArrayContent([1]), "file", "deck.mnemo");

        var client = await ClientAsync();
        var response = await client.PostAsync("/api/app/export-file", form);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(File.Exists(granted));
        Assert.False(File.Exists(elsewhere));
    }

    [Fact]
    public async Task SpendsAGrantSoTheSameTokenCannotWriteTwice()
    {
        var target = Path.Combine(_folder, "deck.mnemo");
        var grant = GrantFor(target);

        var client = await ClientAsync();
        var first = await client.PostAsync("/api/app/export-file", Upload(grant, [1], "deck.mnemo"));
        var second = await client.PostAsync("/api/app/export-file", Upload(grant, [2], "deck.mnemo"));

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, second.StatusCode);
        Assert.Equal([1], await File.ReadAllBytesAsync(target));
    }

    [Fact]
    public async Task ReportsAWriteItCouldNotPerformRatherThanClaimingSuccess()
    {
        var target = Path.Combine(_folder, "occupied.mnemo");
        Directory.CreateDirectory(target);
        await File.WriteAllTextAsync(target + ".part", "other download");

        var client = await ClientAsync();
        var response = await client.PostAsync("/api/app/export-file", Upload(GrantFor(target), [1], "occupied.mnemo"));

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Contains("write_failed", await response.Content.ReadAsStringAsync());
        Assert.Equal("other download", await File.ReadAllTextAsync(target + ".part"));
        Assert.Single(Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task ReplacesOnlyTheGrantedFileWhenAnotherDownloadIsInProgress()
    {
        var target = Path.Combine(_folder, "deck.mnemo");
        await File.WriteAllBytesAsync(target, [9, 9, 9]);
        await File.WriteAllTextAsync(target + ".part", "other download");

        var client = await ClientAsync();
        var response = await client.PostAsync("/api/app/export-file", Upload(GrantFor(target), [1, 2], "deck.mnemo"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal([1, 2], await File.ReadAllBytesAsync(target));
        Assert.Equal("other download", await File.ReadAllTextAsync(target + ".part"));
        Assert.Equal(2, Directory.GetFiles(_folder).Length);
    }

    [Fact]
    public async Task CancellingOneWriteLeavesTheOtherWriteAndThePreviousExportIntact()
    {
        var target = new ExportTarget(_folder, Path.Combine(_folder, "deck.mnemo"));
        await File.WriteAllTextAsync(target.FullPath, "previous export");
        await File.WriteAllTextAsync(target.FullPath + ".part", "other download");
        var first = ExportDestination.PathFor(target);
        var second = ExportDestination.PathFor(target);
        await File.WriteAllTextAsync(first, "one");
        await File.WriteAllTextAsync(second, "two");

        ExportDestination.Discard(first);

        Assert.Equal("two", await File.ReadAllTextAsync(second));
        Assert.Equal("other download", await File.ReadAllTextAsync(target.FullPath + ".part"));
        Assert.Equal("previous export", await File.ReadAllTextAsync(target.FullPath));
        ExportDestination.Discard(second);
        Assert.Equal(2, Directory.GetFiles(_folder).Length);
    }

    [Fact]
    public async Task LeavesNoHalfWrittenSiblingBehind()
    {
        var target = Path.Combine(_folder, "deck.mnemo");

        var client = await ClientAsync();
        await client.PostAsync("/api/app/export-file", Upload(GrantFor(target), [1, 2, 3], "deck.mnemo"));

        Assert.Equal([target], Directory.GetFiles(_folder));
    }

    [Fact]
    public async Task AnswersThatNoChooserCanBeRaisedWithoutAWindow()
    {
        var client = await ClientAsync();
        var response = await client.PostAsync(
            "/api/app/export-file/target",
            new StringContent(
                """{"title":"Save export as","fileName":"deck.mnemo"}""",
                System.Text.Encoding.UTF8,
                "application/json"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadAsStringAsync();
        Assert.Contains("\"available\":false", body);
        Assert.Contains("\"path\":null", body);
    }

    public async ValueTask DisposeAsync()
    {
        _client?.Dispose();
        if (_started)
            await _app.StopAsync();
        await _app.DisposeAsync();
        Directory.Delete(_folder, recursive: true);
    }

    private sealed class SilentLogger : ILoggerService
    {
        public void Log(LogLevel level, string category, string message, Exception? exception = null) { }
    }

    private sealed class MemorySettings : ISettingsService
    {
        private readonly ConcurrentDictionary<string, object?> _values = new(StringComparer.Ordinal);

        public Task<T> GetAsync<T>(string key, T defaultValue = default!) =>
            Task.FromResult(_values.TryGetValue(key, out var value) && value is T typed ? typed : defaultValue);

        public Task SetAsync<T>(string key, T value)
        {
            _values[key] = value;
            SettingChanged?.Invoke(this, key);
            return Task.CompletedTask;
        }

        public Task<bool> ExistsAsync(string key) => Task.FromResult(_values.ContainsKey(key));

        public event EventHandler<string>? SettingChanged;
    }
}

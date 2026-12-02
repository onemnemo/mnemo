using System.Net.Http;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Events;
using Mnemo.Host.Notes;
using Mnemo.Host.Tests.Notes;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Xunit;

namespace Mnemo.Host.Tests.Events;

/// <summary>The origin header reaches the change notice of a request's write, only when it is a plain id.</summary>
public sealed class ChangeOriginMiddlewareTests : IAsyncLifetime
{
    private readonly string _directory = Path.Combine(Path.GetTempPath(), "mnemo-host-origin", Guid.NewGuid().ToString("N"));
    private readonly AppEventHub _hub = new();
    private NoteCommitStore _store = null!;
    private NoteChangeBridge _bridge = null!;
    private WebApplication _app = null!;
    private HttpClient _client = null!;
    private ChangeEventProbe _probe = null!;

    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(_directory);
        var logger = new NoteContentHttpHarness.RecordingLogger();
        var origin = new ChangeOriginAccessor();
        _store = new NoteCommitStore(logger, Path.Combine(_directory, "mnemo.db"), origin: origin);
        await new DatabaseStore(_store, logger).InitializeAsync();
        _bridge = new NoteChangeBridge(_store, _hub, logger, TimeSpan.FromMilliseconds(20));
        _probe = new ChangeEventProbe(_hub);

        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        builder.Services.AddSingleton<IChangeOriginAccessor>(origin);

        _app = builder.Build();
        _app.UseChangeOrigin();
        _app.MapPost("/write", async () =>
        {
            // A real await between the header and the write, as an endpoint has.
            await Task.Yield();
            await _store.PutAsync(new Note { NoteId = Guid.NewGuid().ToString(), Title = "Written" });
            return Results.NoContent();
        });
        await _app.StartAsync();
        _client = _app.GetTestClient();
    }

    public async Task DisposeAsync()
    {
        _client.Dispose();
        await _probe.DisposeAsync();
        _bridge.Dispose();
        await _app.StopAsync();
        await _app.DisposeAsync();
        await _store.DisposeAsync();
        try
        {
            Directory.Delete(_directory, recursive: true);
        }
        catch (IOException)
        {
            // A scratch directory that outlives the run is noise, not a failure.
        }
    }

    private async Task<JsonElement> WriteAsync(string? header)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/write");
        if (header is not null)
            request.Headers.TryAddWithoutValidation(ChangeOriginMiddleware.HeaderName, header);

        (await _client.SendAsync(request)).EnsureSuccessStatusCode();
        // Skips the library notice an earlier write may still have in flight.
        var note = await _probe.NextAsync();
        while (note.Type != NoteChangeBridge.EventName)
            note = await _probe.NextAsync();
        return note.Data.GetProperty("origin");
    }

    [Fact]
    public async Task APlainIdBecomesTheOriginOfTheWrite()
    {
        var origin = await WriteAsync("3f2c9b1e-7a44-4d0e-9b61-0c5e2a1d8f77");

        Assert.Equal("3f2c9b1e-7a44-4d0e-9b61-0c5e2a1d8f77", origin.GetString());
    }

    [Fact]
    public async Task ARequestWithNoHeaderHasNoOrigin()
    {
        var origin = await WriteAsync(null);

        Assert.Equal(JsonValueKind.Null, origin.ValueKind);
    }

    [Theory]
    [InlineData("has space")]
    [InlineData("quote\"inside")]
    [InlineData("a-value-that-is-far-too-long-to-be-an-id-a-value-that-is-far-too-long-to-be-an-id")]
    public async Task AnOddHeaderIsDroppedNotTrusted(string header)
    {
        var origin = await WriteAsync(header);

        Assert.Equal(JsonValueKind.Null, origin.ValueKind);
    }

    [Fact]
    public async Task OneRequestsOriginNeverLeaksIntoTheNext()
    {
        await WriteAsync("window-a");

        var origin = await WriteAsync(null);

        Assert.Equal(JsonValueKind.Null, origin.ValueKind);
    }
}

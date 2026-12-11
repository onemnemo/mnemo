using System.Net;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Host.Startup;
using Xunit;

namespace Mnemo.Host.Tests.Startup;

public sealed class StartupWarmUpTests
{
    [Fact]
    public async Task ReadsWhatThePageAsksForFirstWithTheToken()
    {
        var handler = new RecordingHandler(fail: false);

        await StartupWarmUp.RunAsync(handler, "http://127.0.0.1:1", "secret", "nb", new RecordingLogger());

        Assert.Equal(["/", "/api/settings", "/api/nav", "/api/settings/values", "/api/i18n/nb"], handler.Paths);
        Assert.All(handler.Requests, request =>
        {
            Assert.Equal(HttpMethod.Get, request.Method);
            Assert.Equal("Bearer secret", request.Headers.Authorization?.ToString());
        });
    }

    [Fact]
    public async Task AFailureIsLoggedAndDoesNotStopTheStart()
    {
        var logger = new RecordingLogger();

        await StartupWarmUp.RunAsync(new RecordingHandler(fail: true), "http://127.0.0.1:1", "secret", "nb", logger);

        Assert.Single(logger.Warnings);
    }

    private sealed class RecordingHandler(bool fail) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Requests { get; } = [];

        public IEnumerable<string> Paths => Requests.Select(request => request.RequestUri!.AbsolutePath);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request);
            if (fail)
                throw new HttpRequestException("refused");
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
        }
    }

    private sealed class RecordingLogger : ILoggerService
    {
        public List<string> Warnings { get; } = [];

        public void Log(LogLevel level, string category, string message, Exception? exception = null) { }
        public void Debug(string category, string message) { }
        public void Info(string category, string message) { }
        public void Warning(string category, string message) => Warnings.Add(message);
        public void Error(string category, string message, Exception? exception = null) { }
        public void Critical(string category, string message, Exception? exception = null) { }
    }
}

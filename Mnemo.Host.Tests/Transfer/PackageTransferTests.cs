using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Logging;
using Mnemo.Host.Contracts;
using Mnemo.Host.Transfer;

namespace Mnemo.Host.Tests.Transfer;

public sealed class PackageTransferTests : IAsyncDisposable
{
    private readonly WebApplication _app;

    public PackageTransferTests()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        _app = builder.Build();
        _app.MapPackageTransfer();
    }

    [Fact]
    public async Task APackageIsStagedOnceUnderOneId()
    {
        await _app.StartAsync();
        var response = await _app.GetTestClient().PostAsync("/api/transfer/packages", Upload("Backup.mnemo"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var staged = await response.Content.ReadFromJsonAsync<PackageUploadDto>();
        Assert.NotNull(staged);
        Assert.Equal("Backup.mnemo", staged.FileName);
        Assert.NotNull(TransferStagingStore.ResolveUpload(staged.UploadId));
        TransferStagingStore.DeleteUpload(staged.UploadId);
    }

    [Fact]
    public async Task AnythingButAPackageIsRefused()
    {
        await _app.StartAsync();
        var response = await _app.GetTestClient().PostAsync("/api/transfer/packages", Upload("Trip.md"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public void AnUploadNoModuleClaimedIsDeletedWhenConsumed()
    {
        var uploadId = Stage();

        TransferStagingStore.Consume(uploadId, "notes");

        Assert.Null(TransferStagingStore.ResolveUpload(uploadId));
    }

    [Fact]
    public void ASharedUploadLastsUntilItsLastClaimGoes()
    {
        var uploadId = Stage();
        TransferStagingStore.Claim(uploadId, "notes");
        TransferStagingStore.Claim(uploadId, "flashcards");

        TransferStagingStore.Consume(uploadId, "notes");
        Assert.NotNull(TransferStagingStore.ResolveUpload(uploadId));

        TransferStagingStore.Consume(uploadId, "flashcards");
        Assert.Null(TransferStagingStore.ResolveUpload(uploadId));
    }

    [Fact]
    public void AModuleThatFailedToReadAPackageLeavesItForTheOthers()
    {
        var uploadId = Stage();
        TransferStagingStore.Claim(uploadId, "notes");
        TransferStagingStore.Claim(uploadId, "mindmaps");

        TransferStagingStore.Unclaim(uploadId, "notes");
        Assert.NotNull(TransferStagingStore.ResolveUpload(uploadId));

        TransferStagingStore.Consume(uploadId, "mindmaps");
        Assert.Null(TransferStagingStore.ResolveUpload(uploadId));
    }

    [Fact]
    public void NoModuleCanClaimADeletedUpload()
    {
        var uploadId = Stage();
        TransferStagingStore.Claim(uploadId, "notes");

        TransferStagingStore.DeleteUpload(uploadId);

        Assert.False(TransferStagingStore.Claim(uploadId, "flashcards"));
    }

    public async ValueTask DisposeAsync() => await _app.DisposeAsync();

    private static string Stage()
    {
        var (uploadId, path) = TransferStagingStore.CreateUpload("Backup.mnemo");
        File.WriteAllText(path, "package");
        return uploadId;
    }

    private static MultipartFormDataContent Upload(string fileName)
    {
        var file = new ByteArrayContent("package"u8.ToArray());
        file.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        return new MultipartFormDataContent { { file, "file", fileName } };
    }
}

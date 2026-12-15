using System.Text.Json;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Tests.Notes;

public sealed class NotePdfDtoTests
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    [Fact]
    public void The_views_of_the_databases_bind_in_a_preview_body_and_a_save_body()
    {
        const string options = """{"paper":"a4","databases":{"db-1":{"rowIds":["r3","r1"],"propertyIds":["title","qty"]}}}""";

        var preview = JsonSerializer.Deserialize<NotePdfExportOptionsDto>(options, Web)!;
        var save = JsonSerializer.Deserialize<NotePdfSaveRequestDto>($$"""{"options":{{options}},"grant":"g"}""", Web)!;

        foreach (var dto in new[] { preview, save.Options! })
        {
            var view = Assert.Single(dto.Databases!);
            Assert.Equal("db-1", view.Key);
            Assert.Equal(["r3", "r1"], view.Value.RowIds);
            Assert.Equal(["title", "qty"], view.Value.PropertyIds);
        }
    }
}

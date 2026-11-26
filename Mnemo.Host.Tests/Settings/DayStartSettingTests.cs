using System.Text.Json;
using Mnemo.Core.Services;
using Mnemo.Host.Settings;
using Xunit;

namespace Mnemo.Host.Tests.Settings;

public sealed class DayStartSettingTests
{
    private static JsonElement Text(string value) =>
        JsonDocument.Parse(JsonSerializer.Serialize(value)).RootElement;

    [Theory]
    [InlineData("0")]
    [InlineData("4")]
    [InlineData("23")]
    public void AWholeHourIsAccepted(string raw) =>
        Assert.Null(SettingsEndpoints.RejectBadDayStart(IStudyDayService.DayStartSettingKey, Text(raw)));

    [Theory]
    [InlineData("24")]
    [InlineData("-1")]
    [InlineData("4.5")]
    [InlineData("")]
    [InlineData("late")]
    public void AnythingElseIsRefused(string raw) =>
        Assert.NotNull(SettingsEndpoints.RejectBadDayStart(IStudyDayService.DayStartSettingKey, Text(raw)));
}

using Mnemo.Host.Lifecycle;
using Xunit;

namespace Mnemo.Host.Tests.Lifecycle;

/// <summary>
/// The open-external endpoint passes a string to the system, so only the list of allowed schemes protects it. These
/// tests cover what is allowed and what each refusal returns.
/// </summary>
public sealed class OpenExternalTests
{
    [Theory]
    [InlineData("https://example.com/a?b=1")]
    [InlineData("http://example.com")]
    [InlineData("mailto:someone@example.com")]
    [InlineData("mailto:someone@example.com?subject=Hello")]
    [InlineData("mailto:x@y.z?subject=Hi")]
    [InlineData("tel:+4712345678")]
    [InlineData("tel:555-0100")]
    [InlineData("tel:+47 123 45 678")]
    public void A_web_mail_or_phone_link_is_allowed(string url)
    {
        var uri = LifecycleEndpoints.ResolveExternal(url, out var error);

        Assert.NotNull(uri);
        Assert.Equal(string.Empty, error);
    }

    [Theory]
    [InlineData("file:///C:/Windows/System32/calc.exe")]
    [InlineData("ftp://example.com/a")]
    [InlineData("javascript:alert(1)")]
    [InlineData("ms-settings:regionlanguage")]
    [InlineData("sms:+4712345678")]
    [InlineData("data:text/html,hi")]
    [InlineData("JaVaScRiPt:alert(1)")]
    public void Any_other_scheme_is_refused(string url)
    {
        Assert.Null(LifecycleEndpoints.ResolveExternal(url, out var error));
        Assert.Equal("unsupported_scheme", error);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    [InlineData("example.com")]
    public void Text_that_is_not_an_absolute_uri_is_refused(string? url)
    {
        Assert.Null(LifecycleEndpoints.ResolveExternal(url, out var error));
        Assert.Equal("invalid_url", error);
    }

    [Theory]
    [InlineData(" javascript:alert(1)")]
    [InlineData("	file:///c:/x")]
    [InlineData("/relative/path")]
    public void Padded_or_path_like_text_is_refused(string url)
    {
        Assert.Null(LifecycleEndpoints.ResolveExternal(url, out _));
    }

    [Theory]
    [InlineData("mailto:x@y.z?attach=/etc/passwd")]
    [InlineData("mailto:x@y.z?subject=Hi&attachment=/etc/passwd")]
    [InlineData("tel:abc")]
    [InlineData("tel:/etc/x")]
    public void A_mail_or_phone_link_with_more_than_its_fields_is_refused(string url)
    {
        Assert.Null(LifecycleEndpoints.ResolveExternal(url, out _));
    }

    [Fact]
    public void The_scheme_check_ignores_case()
    {
        Assert.NotNull(LifecycleEndpoints.ResolveExternal("MAILTO:someone@example.com", out _));
        Assert.NotNull(LifecycleEndpoints.ResolveExternal("TEL:+4712345678", out _));
    }
}

namespace Mnemo.Host.Updates;

/// <summary>The error codes the update status reports, which the web and the inbox compare by name.</summary>
public static class UpdateErrorCodes
{
    public const string CheckFailed = "check_failed";
    public const string DownloadFailed = "download_failed";
    public const string ApplyFailed = "apply_failed";
}

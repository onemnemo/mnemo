using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Enums;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Inbox;
using Mnemo.Host.Startup;
using Mnemo.Host.Web;
using Mnemo.Infrastructure.Common;

namespace Mnemo.Host.Lifecycle;

// The request sends a name only so only paths built here reach the shell.
public static class LifecycleEndpoints
{
    /// <param name="Url">An absolute http, https, mailto or tel URI. Anything else is refused.</param>
    public sealed record OpenExternalRequest(string Url);

    private static readonly string[] MailtoKeys = ["subject", "body", "cc", "bcc"];

    /// <summary>
    /// The URI a link may open, or the error name to answer with. The shell hands mailto and tel to the
    /// user's mail or phone app, so a mailto may carry only the compose fields and a tel only a number.
    /// </summary>
    public static Uri? ResolveExternal(string? url, out string error)
    {
        error = string.Empty;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri))
        {
            error = "invalid_url";
            return null;
        }

        if (uri.Scheme is not ("http" or "https" or "mailto" or "tel"))
        {
            error = "unsupported_scheme";
            return null;
        }

        var allowed = uri.Scheme switch
        {
            "mailto" => MailtoQueryAllowed(uri.Query),
            "tel" => Uri.UnescapeDataString(uri.AbsolutePath).All(c => char.IsAsciiDigit(c) || c is '+' or '-' or '(' or ')' or '.' or ' '),
            _ => true,
        };
        if (!allowed)
        {
            error = "unsupported_scheme";
            return null;
        }

        return uri;
    }

    private static bool MailtoQueryAllowed(string query)
    {
        foreach (var pair in query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var key = Uri.UnescapeDataString(pair.Split('=', 2)[0]);
            if (!MailtoKeys.Contains(key, StringComparer.OrdinalIgnoreCase))
                return false;
        }

        return true;
    }

    public sealed record OpenFolderRequest(string Target);

    public sealed record LegacyInstallCheckDto(bool ShouldWarn);

    public sealed record ClientInfoDto(string? UserAgent);

    public sealed record SaveLostRequest(string? NoteId, string? Verdict, string? Trigger);

    public enum OpenFolderOutcome
    {
        Ready,
        UnknownTarget,
        MissingDirectory,
    }

    public static OpenFolderOutcome ResolveFolder(string? target, out string path)
    {
        path = target switch
        {
            // Taken from the paths helper so the folder matches where the logger writes.
            "logs" => MnemoAppPaths.GetLogsDirectory(),
            "data" => MnemoAppPaths.GetLocalUserDataRoot(),
            _ => string.Empty,
        };

        if (path.Length == 0)
            return OpenFolderOutcome.UnknownTarget;

        // The log directory may not exist yet and the data root can move at runtime.
        return Directory.Exists(path) ? OpenFolderOutcome.Ready : OpenFolderOutcome.MissingDirectory;
    }

    public enum SaveLostOutcome
    {
        Recorded,
        UnknownVerdict,
        UnknownTrigger,
        UnusableNote,
    }

    // Invalid input never reaches the log writer.
    public static SaveLostOutcome ResolveSaveLost(SaveLostRequest? body, out string line)
    {
        line = string.Empty;

        var verdict = body?.Verdict;
        // Incomplete means a write landed while typing continued past it.
        if (verdict is not ("failed" or "conflict" or "incomplete"))
            return SaveLostOutcome.UnknownVerdict;

        var trigger = body?.Trigger;
        if (trigger is not ("close" or "shutdown"))
            return SaveLostOutcome.UnknownTrigger;

        var noteId = body?.NoteId;
        if (string.IsNullOrEmpty(noteId) || noteId.Length > 64 || !IsIdentifier(noteId))
            return SaveLostOutcome.UnusableNote;

        line = $"A note's last write did not land. trigger={trigger} note={noteId} verdict={verdict}";
        return SaveLostOutcome.Recorded;
    }

    private static bool IsIdentifier(string value)
    {
        foreach (var c in value)
        {
            if (!char.IsAsciiLetterOrDigit(c) && c != '-' && c != '_')
                return false;
        }

        return true;
    }

    public static void MapLifecycle(this IEndpointRouteBuilder endpoints)
    {
        // Answers are unconditional since the gate only waits after it asks.
        endpoints.MapPost("/api/app/shutdown-ready", (ShutdownGate gate) =>
        {
            gate.SignalReady();
            return Results.NoContent();
        });

        // Holding stops the grace clock because a dialog outlasts the autosave flush it was sized for.
        endpoints.MapPost("/api/app/shutdown-hold", (ShutdownGate gate) =>
        {
            gate.SignalHolding();
            return Results.NoContent();
        });

        endpoints.MapPost("/api/app/shutdown-cancel", (ShutdownGate gate) =>
        {
            gate.SignalCancelled();
            return Results.NoContent();
        });

        // Only validated values are logged since rejected input would reopen the injection path.
        endpoints.MapPost("/api/app/save-lost", async (SaveLostRequest? body, ILoggerService logger, IInboxService? inbox) =>
        {
            if (ResolveSaveLost(body, out var line) != SaveLostOutcome.Recorded)
                return Results.BadRequest(new { error = "invalid_report" });

            logger.Warning(CrashLog.Category, line);
            await InboxSources.SaveLostAsync(inbox, logger, body!.Verdict!).ConfigureAwait(false);
            return Results.NoContent();
        });

        // The scheme allowlist is the security boundary since the shell would open file paths.
        endpoints.MapPost("/api/app/open-external", (OpenExternalRequest body, ILoggerService logger) =>
        {
            if (ResolveExternal(body.Url, out var error) is not { } uri)
                return Results.BadRequest(new { error });

            try
            {
                Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                // The caller is told so a button does not silently do nothing.
                logger.Log(LogLevel.Warning, "Lifecycle", $"Could not open the {uri.Scheme} link.", ex);
                return Results.Problem("Could not open the link.", statusCode: StatusCodes.Status502BadGateway);
            }

            return Results.NoContent();
        });

        // Registered on Windows only so other platforms answer 404.
        if (OperatingSystem.IsWindows())
        {
            endpoints.MapPost("/api/app/open-language-settings", (ILoggerService logger) =>
            {
                try
                {
                    Process.Start(new ProcessStartInfo("ms-settings:regionlanguage") { UseShellExecute = true });
                }
                catch (Exception ex)
                {
                    logger.Log(LogLevel.Warning, "Lifecycle", "Could not open the Windows language settings.", ex);
                    return Results.Problem("Could not open Windows settings.", statusCode: StatusCodes.Status502BadGateway);
                }

                return Results.NoContent();
            });
        }

        // The host supplies the path so this route never judges a caller string.
        endpoints.MapPost("/api/app/open-folder", (OpenFolderRequest body) =>
        {
            switch (ResolveFolder(body.Target, out var path))
            {
                case OpenFolderOutcome.UnknownTarget:
                    return Results.BadRequest(new { error = "unknown_target" });
                case OpenFolderOutcome.MissingDirectory:
                    // Coded because an older host answers the same 404 for a missing route.
                    return Results.Json(
                        new ErrorDto("missing_directory", "That folder does not exist yet."),
                        statusCode: StatusCodes.Status404NotFound);
            }

            try
            {
                Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
            }
            catch (Exception)
            {
                return Results.Problem("Could not open the folder.", statusCode: StatusCodes.Status502BadGateway);
            }

            return Results.NoContent();
        });

        // A POST because it spends the one-shot flag.
        endpoints.MapPost("/api/app/legacy-install-check", async (LegacyInstallWarning warning, CancellationToken ct) =>
            new LegacyInstallCheckDto(await warning.ShouldWarnAsync(ct).ConfigureAwait(false)));

        endpoints.MapPost("/api/app/client-info", (ClientInfoDto body, ILoggerService logger) =>
        {
            logger.Info(CrashLog.Category, $"Boot(engine={SpaHosting.ResolveEngine()}, userAgent={AsLogValue(body.UserAgent)})");
            return Results.NoContent();
        });
    }

    private const int UserAgentLogLimit = 256;

    // Control characters are replaced to prevent log injection.
    internal static string AsLogValue(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return "unknown";

        var bounded = value.Length > UserAgentLogLimit ? value[..UserAgentLogLimit] : value;
        var buffer = bounded.ToCharArray();
        for (var i = 0; i < buffer.Length; i++)
        {
            if (char.IsControl(buffer[i]))
                buffer[i] = ' ';
        }

        return new string(buffer);
    }
}

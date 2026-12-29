using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace LifekitDashboard.Relay;

public sealed record NoteRequest(string? Kind, string? Text);

/// <summary>The receipt the page shows: saved (with the note id) or the error. <c>Announced</c> is
/// false when the note is saved but nothing on the host was woken for it.</summary>
public sealed record NoteReceipt(string Status, string? Id, string? Outcome, string? Problem, bool? Announced = null);

/// <summary>
/// POST /api/relay/note: hands the captain's task or proposal to the host's inbox through the
/// kit-relay forced command, with the dashboard's own key and the dash- request-id prefix. No
/// model call, no shell, no rewriting: the body is "proposal: " or "task: " followed by the text
/// as typed. The command is <c>note &lt;request id&gt;</c>, never with a home word: the relay sends
/// every note to one inbox and refuses a home. Only a request that came through the edge is
/// accepted (<see cref="EdgeGate"/>); the dashboard is reachable from other containers on the
/// shared network, and a note is the owner's word.
/// </summary>
public static class RelayEndpoints
{
    // kit-relay refuses bodies over 32768 bytes; stay under with the prefix.
    private const int MaxBodyBytes = 32768;
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(20);

    // kit-relay's exit codes the page tells apart. 75 is its one "try again later": the rate
    // limit, the inbox's app being closed, the inbox being switched off, or no answer from it in
    // time. The last of those may have saved the note, so the copy does not say it was not sent.
    private const int ExitNotAnnounced = 3;
    private const int ExitTryLater = 75;
    private const string TryLater = "the inbox did not take the note right now; try again later";

    private static readonly UTF8Encoding StrictUtf8 = new(false, true);

    public static void MapRelay(this WebApplication app)
    {
        app.MapPost("/api/relay/note", async (NoteRequest request, RelaySettings settings, IRelayRunner runner, TimeProvider time, HttpContext ctx, ILogger<NoteRequest> log) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            if (request.Kind is not ("proposal" or "task"))
            {
                return Receipt(400, "invalid", problem: "kind must be proposal or task");
            }
            var text = request.Text?.Trim();
            if (string.IsNullOrEmpty(text))
            {
                return Receipt(400, "invalid", problem: "nothing to send");
            }

            var body = $"{request.Kind}: {text}";
            if (Encoding.UTF8.GetByteCount(body) > MaxBodyBytes)
            {
                return Receipt(400, "invalid", problem: "too long (32 KiB limit)");
            }
            if (body.Contains('\0', StringComparison.Ordinal) || !IsStrictUtf8(body))
            {
                return Receipt(400, "invalid", problem: "the text is not valid UTF-8 without NUL bytes");
            }
            if (!settings.Configured)
            {
                return Receipt(503, "not-configured", problem: "relay not configured");
            }

            // The same note the same UTC day is a replay of one note, never two, which is also what
            // makes "try again later" safe when the first attempt was saved without an answer.
            var rid = $"dash-{time.GetUtcNow():yyyyMMdd}-{Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(body)))[..16]}";
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted);
            cts.CancelAfter(Timeout);
            RelayRunResult run;
            try
            {
                run = await runner.RunAsync(SshArgs(settings, rid), body, cts.Token);
            }
            catch (OperationCanceledException)
            {
                return Receipt(502, "error", problem: "the relay timed out; not confirmed saved");
            }

            if (run.ExitCode == ExitTryLater)
            {
                log.LogWarning("relay note {RequestId} deferred by the host: {Detail}", rid, LastLine(run.Stderr));
                return Receipt(503, "try-later", problem: TryLater);
            }
            // Exit 3: the note is in the inbox, only the wake did not fire.
            if (run.ExitCode is not (0 or ExitNotAnnounced))
            {
                log.LogWarning("relay note {RequestId} failed with exit {Exit}", rid, run.ExitCode);
                return Receipt(502, "error", problem: Explain(run));
            }
            if (ParseResult(run.Stdout) is not var (id, outcome, announced))
            {
                log.LogWarning("relay note {RequestId} exited {Exit} without a receipt", rid, run.ExitCode);
                return Receipt(502, "error", problem: "the relay sent no receipt; not confirmed saved");
            }
            return Receipt(200, "saved", id, outcome, announced: run.ExitCode == ExitNotAnnounced ? false : announced);
        }).AddEndpointFilter<EdgeGate>();
    }

    private static bool IsStrictUtf8(string value)
    {
        try
        {
            StrictUtf8.GetBytes(value);
            return true;
        }
        catch (EncoderFallbackException)
        {
            return false;
        }
    }

    // With the kit-relay-shaped ssh_config present it decides host, user and
    // options; without it the same pinned options are spelled out. Either way
    // the key and known_hosts come only from the mounted directory.
    internal static string[] SshArgs(RelaySettings s, string requestId) =>
        File.Exists(s.ConfigPath)
            ? ["-F", s.ConfigPath, "relay", "note", requestId]
            :
            [
                "-F", "none", "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
                "-i", s.KeyPath,
                "-o", $"UserKnownHostsFile={s.KnownHostsPath}", "-o", "HostKeyAlias=lifekit-vps",
                "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10",
                "-o", "RequestTTY=no", "-o", "ForwardAgent=no", "-o", "ClearAllForwardings=yes",
                "-l", s.User!, s.Host, "note", requestId,
            ];

    private static (string? Id, string Outcome, bool Announced)? ParseResult(string stdout)
    {
        // Two JSON lines: kit-relay-received.v1, then the inbox's result.
        foreach (var line in stdout.Split('\n', StringSplitOptions.RemoveEmptyEntries).Reverse())
        {
            try
            {
                using var doc = JsonDocument.Parse(line);
                if (doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("outcome", out var outcome))
                {
                    var id = doc.RootElement.TryGetProperty("id", out var i) ? i.ToString() : null;
                    var announced = !(doc.RootElement.TryGetProperty("announced", out var a) && a.ValueKind == JsonValueKind.False);
                    return (id, outcome.ToString(), announced);
                }
            }
            catch (JsonException)
            {
            }
        }
        return null;
    }

    private static string Explain(RelayRunResult run) => run.ExitCode switch
    {
        65 => $"the host refused the note: {LastLine(run.Stderr)}",
        255 when run.Stderr.Contains("Permission denied", StringComparison.Ordinal) => "relay key rejected by the host",
        255 when run.Stderr.Contains("Host key verification failed", StringComparison.Ordinal) => "relay host key mismatch",
        255 => "the VPS is unreachable; not sent",
        127 => "ssh client missing in the container",
        _ => $"relay failed (exit {run.ExitCode}): {LastLine(run.Stderr)}",
    };

    private static string LastLine(string stderr)
    {
        var line = stderr.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).LastOrDefault() ?? "no detail";
        return line.Length <= 200 ? line : line[..200];
    }

    private static IResult Receipt(int status, string kind, string? id = null, string? outcome = null, string? problem = null, bool? announced = null) =>
        Results.Json(new NoteReceipt(kind, id, outcome, problem, announced), statusCode: status);
}

using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using LifekitDashboard.Relay;

namespace LifekitDashboard.People;

/// <summary>
/// /api/people/*: a thin proxy to lifekit-stack's <c>people-serve</c> (docs/runbook.md "People
/// serve"), so the People page can invite, list and resend while this container holds no
/// Tailscale, Logto or SMTP secret. Only a request through the edge is served
/// (<see cref="EdgeGate"/>): the service treats the forwarded email as the owner, so the identity
/// is the gate's <c>X-Auth-Request-Email</c> of this very request and never anything the browser
/// sends in a body or query. The invite and resend bodies are rebuilt from the known fields; the
/// service validates their values. With the secret unset, or the service not there, the page gets
/// <c>{status:"not-enabled"}</c> and nothing errors.
/// </summary>
public static class PeopleEndpoints
{
    // people-serve refuses bodies over 8 KiB (413); refuse here first rather than relaying them.
    private const int MaxBodyBytes = 8192;

    private static readonly string[] InviteFields = ["email", "rights", "send", "invite_url"];
    private static readonly string[] ResendFields = ["email", "rights", "invite_url"];

    // The service's own refusals, which carry the {ok:false, error:{code, message}} shape the page
    // reads. Anything else (401 is the dashboard's secret being wrong, 404/405 a contract drift) is
    // a 502 from here, so the browser never takes the upstream's 401 for its own sign-in.
    private static readonly int[] PassThroughErrors = [400, 403, 413, 500, 502, 503];

    public static void MapPeople(this WebApplication app)
    {
        var group = app.MapGroup("/api/people").AddEndpointFilter<EdgeGate>();

        group.MapGet("/rights", (PeopleClient client, PeopleSettings settings, HttpContext ctx) =>
            Forward(client, settings, ctx, HttpMethod.Get, "/v1/rights", null));

        // The service also takes ?email= to narrow the list; the page never needs it, so it is not relayed.
        group.MapGet("", (PeopleClient client, PeopleSettings settings, HttpContext ctx) =>
            Forward(client, settings, ctx, HttpMethod.Get, "/v1/people", null));

        group.MapPost("/invite", async (PeopleClient client, PeopleSettings settings, HttpContext ctx) =>
            await ForwardBody(client, settings, ctx, "/v1/people/invite", InviteFields));

        group.MapPost("/resend", async (PeopleClient client, PeopleSettings settings, HttpContext ctx) =>
            await ForwardBody(client, settings, ctx, "/v1/people/resend", ResendFields));
    }

    private static async Task<IResult> ForwardBody(PeopleClient client, PeopleSettings settings, HttpContext ctx, string path, string[] fields)
    {
        var (body, problem) = await ReadBody(ctx.Request, fields, ctx.RequestAborted);
        return body is null
            ? Failure(problem!.Value.Status, problem.Value.Code, problem.Value.Message)
            : await Forward(client, settings, ctx, HttpMethod.Post, path, body);
    }

    private static async Task<IResult> Forward(PeopleClient client, PeopleSettings settings, HttpContext ctx, HttpMethod method, string path, JsonObject? body)
    {
        ctx.Response.Headers.CacheControl = "no-store";
        if (!settings.Enabled)
        {
            return NotEnabled(method, "the People service is not set up on this dashboard");
        }
        // EdgeGate has already refused a request without the forwarded identity.
        var owner = ctx.Request.Headers[EdgeGate.IdentityHeader].ToString().Trim();
        var log = ctx.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("LifekitDashboard.People");
        try
        {
            var reply = await client.SendAsync(method, path, owner, body, ctx.RequestAborted);
            return Relay(reply, method, log);
        }
        catch (PeopleUnavailableException ex) when (ex.Failure == PeopleFailure.Unreachable)
        {
            log.LogWarning("people service unreachable: {Reason}", ex.InnerException?.Message);
            return NotEnabled(method, "the People service cannot be reached");
        }
        catch (PeopleUnavailableException)
        {
            log.LogWarning("people service timed out on {Path}", path);
            return Failure(502, "timeout", method == HttpMethod.Post
                ? "The People service did not answer in time. The invite may have gone through: check the list before trying again."
                : "The People service did not answer in time.");
        }
    }

    private static IResult Relay(PeopleReply reply, HttpMethod method, ILogger log)
    {
        if (reply.Status is >= 200 and < 300)
        {
            return IsJsonObject(reply.Body)
                ? Results.Content(reply.Body, "application/json")
                : Failure(502, "bad_upstream", "The People service sent an answer this page cannot read.");
        }
        if (PassThroughErrors.Contains(reply.Status) && IsError(reply.Body))
        {
            // A service that has no PEOPLE_HOST yet is a service that is not ready: same page state as off.
            if (reply.Status == 503 && ErrorCode(reply.Body) == "not_configured")
            {
                return NotEnabled(method, "the People service is not configured yet");
            }
            return Results.Content(reply.Body, "application/json", statusCode: reply.Status);
        }
        log.LogWarning("people service answered {Status}", reply.Status);
        return reply.Status == 401
            ? Failure(502, "upstream_unauthorized", "The People service refused the dashboard's secret.")
            : Failure(502, "bad_upstream", $"The People service answered with an unexpected status ({reply.Status}).");
    }

    private static async Task<(JsonObject? Body, (int Status, string Code, string Message)? Problem)> ReadBody(HttpRequest request, string[] fields, CancellationToken ct)
    {
        if (request.ContentLength > MaxBodyBytes)
        {
            return (null, (413, "too_large", "The request is too large."));
        }
        using var buffer = new MemoryStream();
        var chunk = new byte[2048];
        int read;
        while ((read = await request.Body.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > MaxBodyBytes)
            {
                return (null, (413, "too_large", "The request is too large."));
            }
            buffer.Write(chunk, 0, read);
        }
        JsonObject? sent;
        try
        {
            sent = JsonNode.Parse(buffer.ToArray()) as JsonObject;
        }
        catch (JsonException)
        {
            sent = null;
        }
        if (sent is null)
        {
            return (null, (400, "bad_request", "The request must be a JSON object."));
        }
        var body = new JsonObject();
        foreach (var field in fields)
        {
            if (sent.TryGetPropertyValue(field, out var value) && value is not null)
            {
                body[field] = value.DeepClone();
            }
        }
        return (body, null);
    }

    private static bool IsJsonObject(string text)
    {
        try
        {
            return JsonNode.Parse(text) is JsonObject;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    // {"ok": false, "error": {"code", "message", ...}}
    private static bool IsError(string text) => ErrorCode(text) is not null;

    private static string? ErrorCode(string text)
    {
        try
        {
            return JsonNode.Parse(text) is JsonObject { } obj && obj["ok"]?.GetValue<bool>() == false
                && obj["error"] is JsonObject error && error["code"] is JsonValue code && code.TryGetValue<string>(out var value)
                ? value
                : null;
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException)
        {
            return null;
        }
    }

    // The page's off state. A read answers 200 so the list view loads as a state, not an error; an
    // action that did not happen answers 503.
    private static IResult NotEnabled(HttpMethod method, string problem) =>
        Results.Json(new { status = "not-enabled", problem }, statusCode: method == HttpMethod.Get ? 200 : 503);

    private static IResult Failure(int status, string code, string message) =>
        Results.Json(new { ok = false, error = new { code, message } }, statusCode: status);
}

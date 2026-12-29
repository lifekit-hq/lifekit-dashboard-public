namespace LifekitDashboard.Push;

/// <summary>The browser's <c>PushSubscription.toJSON()</c> shape.</summary>
public sealed record SubscribeRequest(string? Endpoint, SubscribeKeys? Keys);

public sealed record SubscribeKeys(string? P256dh, string? Auth);

public sealed record UnsubscribeRequest(string? Endpoint);

/// <summary>
/// The page's push API: the VAPID public key, subscribe and unsubscribe.
/// These are the app's only write endpoints. Like every path here they are
/// reachable only through the container's loopback port, which the box
/// publishes over tailscale serve (the ts.net HTTPS origin), never a public
/// edge. With push off all three answer 404 and the page hides its toggle.
/// </summary>
public static class PushEndpoints
{
    private const int MaxEndpointLength = 2048;
    private const int MaxKeyLength = 256;

    public static void MapPush(this WebApplication app)
    {
        var push = app.MapGroup("/api/push");

        push.MapGet("/key", (PushSettings settings, HttpContext ctx) =>
        {
            if (!settings.Enabled) return Off();
            ctx.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new { publicKey = settings.PublicKey });
        });

        push.MapPost("/subscribe", (SubscribeRequest body, PushSettings settings, SubscriptionStore store, TimeProvider time) =>
        {
            if (!settings.Enabled) return Off();
            if (!IsPushEndpoint(body.Endpoint)
                || !IsKey(body.Keys?.P256dh)
                || !IsKey(body.Keys?.Auth))
            {
                return Results.Json(new { status = "invalid", problem = "expected a PushSubscription: https endpoint, keys.p256dh, keys.auth" }, statusCode: 400);
            }
            store.Upsert(new StoredSubscription(body.Endpoint!, body.Keys!.P256dh!, body.Keys.Auth!), time.GetUtcNow().ToUnixTimeSeconds());
            return Results.NoContent();
        });

        push.MapPost("/unsubscribe", (UnsubscribeRequest body, PushSettings settings, SubscriptionStore store) =>
        {
            if (!settings.Enabled) return Off();
            if (!IsPushEndpoint(body.Endpoint))
            {
                return Results.Json(new { status = "invalid", problem = "expected the subscription's https endpoint" }, statusCode: 400);
            }
            store.Remove(body.Endpoint!);
            return Results.NoContent();
        });
    }

    private static IResult Off() => Results.Json(new { status = "disabled" }, statusCode: 404);

    private static bool IsPushEndpoint(string? endpoint) =>
        endpoint is { Length: > 0 and <= MaxEndpointLength }
        && Uri.TryCreate(endpoint, UriKind.Absolute, out var uri)
        && uri.Scheme == Uri.UriSchemeHttps;

    // p256dh and auth are base64url.
    private static bool IsKey(string? key) =>
        key is { Length: > 0 and <= MaxKeyLength }
        && key.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or '=');
}

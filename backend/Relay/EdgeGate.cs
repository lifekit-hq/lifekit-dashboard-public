using System.Security.Cryptography;
using System.Text;

namespace LifekitDashboard.Relay;

/// <summary>
/// What proves a request came through the edge (lifekit-stack's Traefik + oauth2-proxy sign-in gate)
/// rather than straight over the shared docker network. <see cref="Proof"/> is a secret the edge adds
/// as <see cref="EdgeGate.ProofHeader"/> after the sign-in check (a Traefik headers middleware
/// overwrites a client's copy, the way devclaw's bearer is added); no other container holds it.
/// </summary>
public sealed record EdgeSettings(string? Proof)
{
    public bool Configured => !string.IsNullOrEmpty(Proof);

    public static EdgeSettings From(IConfiguration config) => new(
        config["RELAY_EDGE_PROOF"] is { Length: > 0 } proof ? proof : null);
}

/// <summary>
/// Refuses a relay request that did not come through the edge: 503 while no proof secret is
/// configured (closed, never open), 401 without the proof and the forwarded identity, 403 with a
/// wrong proof. The identity header is oauth2-proxy's
/// <c>X-Auth-Request-Email</c>, which Traefik's forwardAuth must list in <c>authResponseHeaders</c>
/// so it replaces any client-supplied copy.
/// </summary>
public sealed class EdgeGate(EdgeSettings settings) : IEndpointFilter
{
    public const string ProofHeader = "X-Lifekit-Edge-Proof";
    public const string IdentityHeader = "X-Auth-Request-Email";

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var ctx = context.HttpContext;
        ctx.Response.Headers.CacheControl = "no-store";
        if (!settings.Configured)
        {
            return Refuse(503, "not-configured", "edge proof not configured");
        }
        var proof = ctx.Request.Headers[ProofHeader].ToString();
        var email = ctx.Request.Headers[IdentityHeader].ToString().Trim();
        if (proof.Length == 0 || email.Length == 0)
        {
            return Refuse(401, "unauthorized", "sign in through the edge");
        }
        if (!SecretEquals(proof, settings.Proof!))
        {
            return Refuse(403, "forbidden", "not allowed");
        }
        return await next(context);
    }

    // Hash both sides so the comparison is constant-time whatever the lengths.
    private static bool SecretEquals(string given, string expected) =>
        CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(given)), SHA256.HashData(Encoding.UTF8.GetBytes(expected)));

    private static IResult Refuse(int status, string kind, string problem) =>
        Results.Json(new NoteReceipt(kind, null, null, problem), statusCode: status);
}

using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace LifekitDashboard.Machine;

/// <summary>
/// The fleet's own Logto identity (lifekit-stack docs/runbook.md "Fleet identity (fleet-agent)"):
/// a machine-to-machine token for one API resource, carrying only the scopes the app's role holds.
/// The edge (lifekit-stack Traefik) lets a request that carries a bearer past the sign-in check on
/// the fleet read paths and forwards it untouched; this app is what accepts it. A token is taken
/// only when its signature, issuer, audience and expiry hold AND it carries <see cref="ReadScope"/>.
/// <see cref="Issuer"/> unset = machine access off: every bearer is refused.
/// </summary>
public sealed record FleetAgentSettings(string? Issuer, string Audience, Uri JwksUrl)
{
    public const string DefaultAudience = "https://fleet.lifekit.internal/api";
    public const string DefaultJwksUrl = "http://logto:3001/oidc/jwks";

    public bool Enabled => !string.IsNullOrEmpty(Issuer);

    public static FleetAgentSettings From(IConfiguration config) => new(
        config["FLEET_AGENT_ISSUER"] is { Length: > 0 } issuer ? issuer : null,
        config["FLEET_AGENT_AUDIENCE"] is { Length: > 0 } audience ? audience : DefaultAudience,
        Uri.TryCreate(config["FLEET_AGENT_JWKS_URL"], UriKind.Absolute, out var url)
            && url.Scheme is "http" or "https"
                ? url
                : new Uri(DefaultJwksUrl));
}

/// <summary>Where the signing keys come from: Logto's JWKS document, as text.</summary>
public interface IJwksSource
{
    Task<string> FetchAsync(CancellationToken ct);
}

internal sealed class HttpJwksSource(HttpClient http, FleetAgentSettings settings) : IJwksSource
{
    public async Task<string> FetchAsync(CancellationToken ct)
    {
        using var resp = await http.GetAsync(settings.JwksUrl, ct);
        resp.EnsureSuccessStatusCode();
        return await resp.Content.ReadAsStringAsync(ct);
    }
}

/// <summary>
/// The token handler's key source: Logto's JWKS, cached for ten minutes and re-read on an unknown
/// <c>kid</c> (a key rotation), at most once per 30 seconds so a flood of bad tokens cannot turn
/// into a flood of calls to Logto. A failed read keeps the last good keys; with none, tokens are refused.
/// </summary>
internal sealed class FleetAgentKeys(IJwksSource source, FleetAgentSettings settings, TimeProvider time, ILogger<FleetAgentKeys> log)
    : IConfigurationManager<OpenIdConnectConfiguration>
{
    private static readonly TimeSpan Ttl = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan MinRefresh = TimeSpan.FromSeconds(30);

    private readonly SemaphoreSlim _gate = new(1, 1);
    private OpenIdConnectConfiguration? _config;
    private DateTimeOffset _expires;
    private DateTimeOffset _nextAttempt;
    private volatile bool _refreshRequested;

    public async Task<OpenIdConnectConfiguration> GetConfigurationAsync(CancellationToken cancel)
    {
        if (_config is { } fresh && !_refreshRequested && time.GetUtcNow() < _expires)
        {
            return fresh;
        }
        await _gate.WaitAsync(cancel);
        try
        {
            var now = time.GetUtcNow();
            var due = _config is null || now >= _expires || _refreshRequested;
            if (due && now >= _nextAttempt)
            {
                _nextAttempt = now + MinRefresh;
                _refreshRequested = false;
                try
                {
                    _config = Build(await source.FetchAsync(cancel));
                    _expires = now + Ttl;
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    log.LogWarning(ex, "fleet-agent: reading the signing keys failed");
                    _expires = now + MinRefresh;
                }
            }
            // With no key ever read the answer is a key set with no keys, not an exception: the
            // auth middleware runs this scheme on any request that carries an Authorization header
            // (it is the only scheme registered, so it is the default), outside the endpoint
            // filter's try/catch, and a throw there is a 500. No keys = no signature can verify = refused.
            // It is not stored, so the next read after the retry window is still due.
            return _config ?? new OpenIdConnectConfiguration { Issuer = settings.Issuer };
        }
        finally
        {
            _gate.Release();
        }
    }

    public void RequestRefresh() => _refreshRequested = true;

    private OpenIdConnectConfiguration Build(string jwks)
    {
        var config = new OpenIdConnectConfiguration { Issuer = settings.Issuer };
        foreach (var key in new JsonWebKeySet(jwks).GetSigningKeys())
        {
            config.SigningKeys.Add(key);
        }
        return config;
    }
}

public static class FleetAgent
{
    public const string Scheme = "FleetAgent";
    public const string ReadScope = "fleet:read";

    /// <summary>
    /// Registers a named JWT bearer scheme (no default scheme, no middleware: only the endpoint
    /// filter below calls it, so every other route behaves exactly as before).
    /// </summary>
    public static IServiceCollection AddFleetAgent(this IServiceCollection services)
    {
        services.AddSingleton(sp => FleetAgentSettings.From(sp.GetRequiredService<IConfiguration>()));
        services.AddHttpClient<IJwksSource, HttpJwksSource>((sp, http) =>
        {
            http.Timeout = TimeSpan.FromSeconds(5);
        });
        services.AddSingleton<FleetAgentKeys>();
        services.AddAuthentication().AddJwtBearer(Scheme, _ => { });
        services.AddOptions<JwtBearerOptions>(Scheme).Configure<FleetAgentSettings, FleetAgentKeys>((o, settings, keys) =>
        {
            o.ConfigurationManager = keys;
            o.MapInboundClaims = false;
            o.SaveToken = false;
            o.RequireHttpsMetadata = false;
            o.TokenValidationParameters = new TokenValidationParameters
            {
                ValidateIssuer = true,
                ValidIssuer = settings.Issuer,
                ValidateAudience = true,
                ValidAudience = settings.Audience,
                ValidateLifetime = true,
                RequireExpirationTime = true,
                RequireSignedTokens = true,
                ValidateIssuerSigningKey = true,
                // Logto signs with ES384 (the edge's oauth2-proxy pins the same).
                ValidAlgorithms = ["ES384"],
                ClockSkew = TimeSpan.FromSeconds(30),
            };
        });
        return services;
    }

    public static bool HasScope(ClaimsPrincipal principal, string scope) =>
        principal.FindAll("scope").Concat(principal.FindAll("scp"))
            .SelectMany(c => c.Value.Split(' ', StringSplitOptions.RemoveEmptyEntries))
            .Contains(scope, StringComparer.Ordinal);
}

/// <summary>
/// On a fleet read endpoint: a request without an Authorization header is the signed-in browser
/// the edge already checked, and passes as before. A request WITH one is a machine call and must
/// carry a valid <c>fleet-agent</c> token holding <see cref="FleetAgent.ReadScope"/>: 401 when the
/// token is missing, malformed, expired, from another issuer, for another audience or signed with
/// another key (or machine access is off), 403 when it is valid but lacks the scope. A bad token is
/// never read as "no token".
/// </summary>
public sealed class FleetAgentRead(FleetAgentSettings settings, ILogger<FleetAgentRead> log) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var ctx = context.HttpContext;
        if (!ctx.Request.Headers.ContainsKey("Authorization"))
        {
            return await next(context);
        }
        ctx.Response.Headers.CacheControl = "no-store";
        if (!settings.Enabled)
        {
            return Unauthorized(ctx);
        }
        AuthenticateResult result;
        try
        {
            result = await ctx.AuthenticateAsync(FleetAgent.Scheme);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.LogWarning(ex, "fleet-agent: token check failed on {Path}", ctx.Request.Path.Value);
            return Unauthorized(ctx);
        }
        if (!result.Succeeded || result.Principal is null)
        {
            return Unauthorized(ctx);
        }
        if (!FleetAgent.HasScope(result.Principal, FleetAgent.ReadScope))
        {
            log.LogInformation("fleet-agent: token for {Client} refused on {Path}: missing scope",
                result.Principal.FindFirstValue("sub"), ctx.Request.Path.Value);
            return Results.Json(new { status = "forbidden", problem = $"scope {FleetAgent.ReadScope} required" }, statusCode: 403);
        }
        log.LogInformation("fleet-agent: read {Path} by {Client}", ctx.Request.Path.Value, result.Principal.FindFirstValue("sub"));
        return await next(context);
    }

    private static IResult Unauthorized(HttpContext ctx)
    {
        ctx.Response.Headers.WWWAuthenticate = "Bearer";
        return Results.Json(new { status = "unauthorized", problem = "a valid fleet-agent token is required" }, statusCode: 401);
    }
}

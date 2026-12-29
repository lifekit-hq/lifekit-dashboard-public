using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using LifekitDashboard.Machine;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// The fleet-agent machine read: a bearer on /api/fleet, /api/fleet/metrics and /api/fleet/quota is
/// accepted only with a valid Logto-shaped token holding fleet:read. Tokens are minted here with a
/// locally generated P-384 key and served as the JWKS; no Logto, no real secret.
/// </summary>
public sealed class FleetAgentTests : IDisposable
{
    private const string Issuer = "https://box.example.ts.net:3001/oidc";
    private const string Audience = "https://fleet.lifekit.internal/api";
    private const string Kid = "test-key-1";

    private static readonly string[] ReadPaths = ["/api/fleet", "/api/fleet/metrics", "/api/fleet/quota"];

    private readonly ECDsa _key = ECDsa.Create(ECCurve.NamedCurves.nistP384);
    private readonly ECDsa _otherKey = ECDsa.Create(ECCurve.NamedCurves.nistP384);
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));

    public FleetAgentTests()
    {
        Directory.CreateDirectory(_dir);
        File.WriteAllText(Path.Combine(_dir, "home-summary.json"), """{"schema":"fm-secondmate-home-summary.v1","generated_epoch":1790929601}""");
    }

    public void Dispose()
    {
        _key.Dispose();
        _otherKey.Dispose();
    }

    private sealed class FixedJwks(string json) : IJwksSource
    {
        public Task<string> FetchAsync(CancellationToken ct) => Task.FromResult(json);
    }

    private sealed class SwitchableJwks : IJwksSource
    {
        public Func<string> Next { get; set; } = () => throw new HttpRequestException("logto unreachable");

        public int Calls { get; private set; }

        public Task<string> FetchAsync(CancellationToken ct)
        {
            Calls++;
            return Task.FromResult(Next());
        }
    }

    private sealed class ManualTime(DateTimeOffset start) : TimeProvider
    {
        private DateTimeOffset _now = start;

        public override DateTimeOffset GetUtcNow() => _now;

        public void Advance(TimeSpan by) => _now += by;
    }

    private static string JwksOf(params (ECDsa Key, string Kid)[] keys)
    {
        var set = new JsonWebKeySet();
        foreach (var (key, kid) in keys)
        {
            var jwk = JsonWebKeyConverter.ConvertFromECDsaSecurityKey(new ECDsaSecurityKey(key) { KeyId = kid });
            jwk.Use = "sig";
            set.Keys.Add(jwk);
        }
        return JsonSerializer.Serialize(set, new JsonSerializerOptions { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull });
    }

    private string Jwks() => JwksOf((_key, Kid));

    private WebApplicationFactory<Program> Factory(bool enabled = true, IJwksSource? source = null, TimeProvider? time = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("FLEET_SUMMARY_PATH", Path.Combine(_dir, "home-summary.json"));
            if (enabled)
            {
                builder.UseSetting("FLEET_AGENT_ISSUER", Issuer);
            }
            builder.ConfigureTestServices(services =>
            {
                services.AddSingleton<IJwksSource>(source ?? new FixedJwks(Jwks()));
                if (time is not null)
                {
                    services.AddSingleton(time);
                }
            });
        });

    private string Token(
        string scope = "fleet:read",
        string issuer = Issuer,
        string audience = Audience,
        ECDsa? signWith = null,
        TimeSpan? lifetime = null,
        string algorithm = SecurityAlgorithms.EcdsaSha384,
        string kid = Kid)
    {
        var now = DateTime.UtcNow;
        var life = lifetime ?? TimeSpan.FromMinutes(30);
        var key = new ECDsaSecurityKey(signWith ?? _key) { KeyId = kid };
        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = issuer,
            Audience = audience,
            IssuedAt = now.AddHours(-2),
            NotBefore = now.AddHours(-2),
            Expires = now + life,
            Claims = new Dictionary<string, object> { ["sub"] = "fleet-agent-client", ["scope"] = scope },
            SigningCredentials = new SigningCredentials(key, algorithm),
        };
        return new JsonWebTokenHandler().CreateToken(descriptor);
    }

    private static async Task<HttpStatusCode> Get(HttpClient client, string path, string? token)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, path);
        if (token is not null)
        {
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
        using var resp = await client.SendAsync(req);
        return resp.StatusCode;
    }

    [Fact]
    public async Task AValidFleetReadTokenReadsEveryFleetReadEndpoint()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();
        var token = Token();

        foreach (var path in ReadPaths)
        {
            Assert.Equal(HttpStatusCode.OK, await Get(client, path, token));
        }
    }

    [Fact]
    public async Task ARequestWithoutAnAuthorizationHeaderIsTheSignedInPathAndIsUnchanged()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();

        foreach (var path in ReadPaths)
        {
            Assert.Equal(HttpStatusCode.OK, await Get(client, path, null));
        }
    }

    [Fact]
    public async Task ATokenWithoutTheReadScopeIsForbidden()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();

        foreach (var scope in new[] { "", "fleet:recategorise", "basket:price-ingest fleet:recategorise", "fleet:readonly" })
        {
            foreach (var path in ReadPaths)
            {
                Assert.Equal(HttpStatusCode.Forbidden, await Get(client, path, Token(scope: scope)));
            }
        }
    }

    [Fact]
    public async Task TheReadScopeAmongOthersIsAccepted()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.OK, await Get(client, "/api/fleet", Token(scope: "basket:catalog-read fleet:read fleet:recategorise")));
    }

    [Fact]
    public async Task ABadTokenIsRefusedNeverReadAsNoToken()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();

        var bad = new Dictionary<string, string>
        {
            ["wrong issuer"] = Token(issuer: "https://elsewhere.example/oidc"),
            ["wrong audience"] = Token(audience: "https://other.example/api"),
            ["expired"] = Token(lifetime: TimeSpan.FromMinutes(-10)),
            ["another key"] = Token(signWith: _otherKey),
            ["not a jwt"] = "not-a-token",
            ["empty"] = "",
        };
        foreach (var (name, token) in bad)
        {
            foreach (var path in ReadPaths)
            {
                Assert.True(HttpStatusCode.Unauthorized == await Get(client, path, token), $"{name} on {path}");
            }
        }
    }

    [Fact]
    public async Task AnUnsignedOrHmacTokenIsRefused()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();
        var handler = new JsonWebTokenHandler();
        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Audience = Audience,
            Expires = DateTime.UtcNow.AddMinutes(30),
            Claims = new Dictionary<string, object> { ["scope"] = "fleet:read" },
            SigningCredentials = new SigningCredentials(
                new SymmetricSecurityKey(RandomNumberGenerator.GetBytes(64)) { KeyId = Kid }, SecurityAlgorithms.HmacSha512),
        };

        Assert.Equal(HttpStatusCode.Unauthorized, await Get(client, "/api/fleet", handler.CreateToken(descriptor)));

        var header = Convert.ToBase64String("""{"alg":"none"}"""u8.ToArray()).TrimEnd('=');
        var payload = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(
            $$"""{"iss":"{{Issuer}}","aud":"{{Audience}}","exp":{{DateTimeOffset.UtcNow.AddHours(1).ToUnixTimeSeconds()}},"scope":"fleet:read"}""")).TrimEnd('=');
        Assert.Equal(HttpStatusCode.Unauthorized, await Get(client, "/api/fleet", $"{header}.{payload}."));
    }

    [Fact]
    public async Task MachineAccessIsOffWithoutAnIssuer()
    {
        using var factory = Factory(enabled: false);
        using var client = factory.CreateClient();

        foreach (var path in ReadPaths)
        {
            Assert.Equal(HttpStatusCode.Unauthorized, await Get(client, path, Token()));
        }
        // The signed-in path does not depend on it.
        Assert.Equal(HttpStatusCode.OK, await Get(client, "/api/fleet", null));
    }

    [Fact]
    public async Task ATokenReachesNothingBeyondTheFleetReadEndpoints()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();
        var token = Token();

        // Relay and People stay behind the edge proof; a fleet-agent token is not one.
        using var note = new HttpRequestMessage(HttpMethod.Post, "/api/relay/note")
        {
            Content = new StringContent("""{"kind":"task","text":"x"}""", System.Text.Encoding.UTF8, "application/json"),
        };
        note.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var noteResp = await client.SendAsync(note);
        Assert.True(noteResp.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.ServiceUnavailable);

        Assert.True(await Get(client, "/api/people", token) is HttpStatusCode.Unauthorized or HttpStatusCode.ServiceUnavailable);
        Assert.True(await Get(client, "/api/me/preferences", token) is HttpStatusCode.Unauthorized or HttpStatusCode.ServiceUnavailable);
    }

    [Fact]
    public async Task ARefusalNamesNoDetailAndIsNotCached()
    {
        using var factory = Factory();
        using var client = factory.CreateClient();
        using var req = new HttpRequestMessage(HttpMethod.Get, "/api/fleet");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Token(issuer: "https://elsewhere.example/oidc"));

        using var resp = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
        Assert.Contains("Bearer", resp.Headers.WwwAuthenticate.ToString());
        var body = await resp.Content.ReadAsStringAsync();
        Assert.DoesNotContain("elsewhere", body);
    }

    [Fact]
    public async Task UnreadableSigningKeysRefuseTheBearerWith401NotA500AndRecoverOnceReadable()
    {
        var source = new SwitchableJwks();
        var time = new ManualTime(DateTimeOffset.UtcNow);
        using var factory = Factory(source: source, time: time);
        using var client = factory.CreateClient();
        var token = Token();

        foreach (var path in ReadPaths)
        {
            Assert.Equal(HttpStatusCode.Unauthorized, await Get(client, path, token));
        }
        Assert.Equal(HttpStatusCode.Unauthorized, await Get(client, "/api/fleet", "not-a-token"));

        source.Next = Jwks;
        time.Advance(TimeSpan.FromSeconds(31));
        Assert.Equal(HttpStatusCode.OK, await Get(client, "/api/fleet", token));
    }

    [Fact]
    public async Task AFailedKeyReadIsNotRetriedWithinThirtySeconds()
    {
        var source = new SwitchableJwks();
        var time = new ManualTime(DateTimeOffset.UtcNow);
        using var factory = Factory(source: source, time: time);
        using var client = factory.CreateClient();
        var token = Token();

        await Get(client, "/api/fleet", token);
        await Get(client, "/api/fleet", token);
        time.Advance(TimeSpan.FromSeconds(10));
        await Get(client, "/api/fleet", token);
        Assert.Equal(1, source.Calls);

        time.Advance(TimeSpan.FromSeconds(21));
        await Get(client, "/api/fleet", token);
        Assert.Equal(2, source.Calls);
    }

    [Fact]
    public async Task ARotatedKeyIsServedAfterTheRefreshWindowAndNotBefore()
    {
        const string RotatedKid = "test-key-2";
        var source = new SwitchableJwks { Next = Jwks };
        var time = new ManualTime(DateTimeOffset.UtcNow);
        using var factory = Factory(source: source, time: time);
        using var client = factory.CreateClient();
        var rotated = Token(signWith: _otherKey, kid: RotatedKid);

        Assert.Equal(HttpStatusCode.OK, await Get(client, "/api/fleet", Token()));
        Assert.Equal(HttpStatusCode.Unauthorized, await Get(client, "/api/fleet", rotated));

        source.Next = () => JwksOf((_key, Kid), (_otherKey, RotatedKid));
        time.Advance(TimeSpan.FromSeconds(10));
        Assert.Equal(HttpStatusCode.Unauthorized, await Get(client, "/api/fleet", rotated));
        Assert.Equal(1, source.Calls);

        time.Advance(TimeSpan.FromSeconds(21));
        Assert.Equal(HttpStatusCode.OK, await Get(client, "/api/fleet", rotated));
        Assert.Equal(HttpStatusCode.OK, await Get(client, "/api/fleet", Token()));
    }

    [Fact]
    public async Task TheLastGoodKeysSurviveAFailedRereadAfterTheTtl()
    {
        var source = new SwitchableJwks { Next = Jwks };
        var time = new ManualTime(DateTimeOffset.UtcNow);
        using var factory = Factory(source: source, time: time);
        using var client = factory.CreateClient();
        var token = Token();

        Assert.Equal(HttpStatusCode.OK, await Get(client, "/api/fleet", token));

        source.Next = () => throw new HttpRequestException("logto unreachable");
        time.Advance(TimeSpan.FromMinutes(11));
        Assert.Equal(HttpStatusCode.OK, await Get(client, "/api/fleet", token));
        Assert.Equal(2, source.Calls);
    }
}

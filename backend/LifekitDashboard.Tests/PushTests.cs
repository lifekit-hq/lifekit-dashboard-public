using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using LifekitDashboard.Push;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// The push API, the SQLite subscription store and the fan-out. Every test
/// uses its own temp database and generated VAPID keys; nothing reaches a
/// real push service.
/// </summary>
public class PushTests
{
    private static string TempDb() =>
        Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"), "push.db");

    private static string B64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    // A P-256 VAPID pair in the form web-push tools print: the 65-byte
    // uncompressed public point and the 32-byte private scalar, base64url.
    private static (string Public, string Private) VapidKeys()
    {
        using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var p = ec.ExportParameters(includePrivateParameters: true);
        return (B64Url([0x04, .. p.Q.X!, .. p.Q.Y!]), B64Url(p.D!));
    }

    private static WebApplicationFactory<Program> Factory(string dbPath, bool enabled)
    {
        var (pub, priv) = VapidKeys();
        return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("FLEET_SUMMARY_PATH", Path.Combine(Path.GetDirectoryName(dbPath)!, "absent.json"));
            builder.UseSetting("PUSH_DB_PATH", dbPath);
            if (enabled)
            {
                builder.UseSetting("VAPID_PUBLIC_KEY", pub);
                builder.UseSetting("VAPID_PRIVATE_KEY", priv);
                builder.UseSetting("VAPID_SUBJECT", "mailto:owner@example.com");
            }
        });
    }

    private static object Subscription(string endpoint = "https://push.example.com/send/abc") =>
        new { endpoint, expirationTime = (long?)null, keys = new { p256dh = "fixture-p256dh-public-key", auth = "fixture-auth-secret" } };

    [Fact]
    public async Task WithoutVapidKeysPushIsOffAndNoStoreIsCreated()
    {
        var db = TempDb();
        Directory.CreateDirectory(Path.GetDirectoryName(db)!);
        using var factory = Factory(db, enabled: false);
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/push/key")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/push/subscribe", Subscription())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/push/unsubscribe", new { endpoint = "https://push.example.com/x" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/healthz")).StatusCode);
        Assert.False(File.Exists(db));
    }

    [Fact]
    public async Task ServesThePublicKeyWhenOn()
    {
        var db = TempDb();
        Directory.CreateDirectory(Path.GetDirectoryName(db)!);
        using var factory = Factory(db, enabled: true);
        using var client = factory.CreateClient();

        var resp = await client.GetAsync("/api/push/key");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        Assert.Equal(factory.Services.GetRequiredService<PushSettings>().PublicKey, doc.RootElement.GetProperty("publicKey").GetString());
    }

    [Fact]
    public async Task SubscribeStoresAndUnsubscribeRemoves()
    {
        var db = TempDb();
        Directory.CreateDirectory(Path.GetDirectoryName(db)!);
        using var factory = Factory(db, enabled: true);
        using var client = factory.CreateClient();
        var store = factory.Services.GetRequiredService<SubscriptionStore>();

        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/push/subscribe", Subscription())).StatusCode);
        // Re-subscribing from the same install is an upsert, not a second row.
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/push/subscribe", Subscription())).StatusCode);
        var sub = Assert.Single(store.All());
        Assert.Equal("https://push.example.com/send/abc", sub.Endpoint);
        Assert.Equal("fixture-auth-secret", sub.Auth);

        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsJsonAsync("/api/push/unsubscribe", new { endpoint = sub.Endpoint })).StatusCode);
        Assert.Empty(store.All());
    }

    [Theory]
    [InlineData("""{"endpoint":"http://push.example.com/x","keys":{"p256dh":"abc","auth":"def"}}""")]
    [InlineData("""{"endpoint":"https://push.example.com/x","keys":{"p256dh":"abc"}}""")]
    [InlineData("""{"endpoint":"https://push.example.com/x","keys":{"p256dh":"a b","auth":"def"}}""")]
    [InlineData("""{"keys":{"p256dh":"abc","auth":"def"}}""")]
    [InlineData("""{"endpoint":"not a url","keys":{"p256dh":"abc","auth":"def"}}""")]
    public async Task RejectsWhatIsNotAPushSubscription(string body)
    {
        var db = TempDb();
        Directory.CreateDirectory(Path.GetDirectoryName(db)!);
        using var factory = Factory(db, enabled: true);
        using var client = factory.CreateClient();

        var resp = await client.PostAsync("/api/push/subscribe", new StringContent(body, System.Text.Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Empty(factory.Services.GetRequiredService<SubscriptionStore>().All());
    }

    private sealed class FakeTransport(Func<StoredSubscription, PushOutcome> outcome) : IPushTransport
    {
        public List<(string Endpoint, string Payload, bool Urgent)> Sent { get; } = [];

        public Task<PushOutcome> SendAsync(StoredSubscription sub, string payload, bool urgent, CancellationToken ct)
        {
            Sent.Add((sub.Endpoint, payload, urgent));
            return Task.FromResult(outcome(sub));
        }
    }

    [Fact]
    public async Task TheDispatcherSendsToEverySubscriptionAndPrunesTheGoneOnes()
    {
        var db = TempDb();
        Directory.CreateDirectory(Path.GetDirectoryName(db)!);
        var store = new SubscriptionStore(db);
        store.EnsureCreated();
        store.Upsert(new StoredSubscription("https://push.example.com/live", "k", "a"), 1);
        store.Upsert(new StoredSubscription("https://push.example.com/gone", "k", "a"), 2);
        store.Upsert(new StoredSubscription("https://push.example.com/flaky", "k", "a"), 3);
        var transport = new FakeTransport(s => s.Endpoint switch
        {
            "https://push.example.com/gone" => PushOutcome.Gone,
            "https://push.example.com/flaky" => PushOutcome.Failed,
            _ => PushOutcome.Delivered,
        });
        var dispatcher = new PushDispatcher(store, transport, NullLogger<PushDispatcher>.Instance);

        await dispatcher.SendAsync(new PushNote("Ship: ledger", "Blocked: waiting on CI", "/#fleet", "task-t1", Urgent: true), CancellationToken.None);

        Assert.Equal(3, transport.Sent.Count);
        Assert.All(transport.Sent, s => Assert.True(s.Urgent));
        using var payload = JsonDocument.Parse(transport.Sent[0].Payload);
        Assert.Equal("Ship: ledger", payload.RootElement.GetProperty("title").GetString());
        Assert.Equal("Blocked: waiting on CI", payload.RootElement.GetProperty("body").GetString());
        Assert.Equal("/#fleet", payload.RootElement.GetProperty("url").GetString());
        Assert.Equal("task-t1", payload.RootElement.GetProperty("tag").GetString());
        // Gone is pruned; a failure (VAPID config, network) keeps the row.
        Assert.Equal(["https://push.example.com/live", "https://push.example.com/flaky"], store.All().Select(s => s.Endpoint));
    }

    private sealed class StatusHandler(HttpStatusCode status) : HttpMessageHandler
    {
        public HttpRequestMessage? Request { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Request = request;
            return Task.FromResult(new HttpResponseMessage(status));
        }
    }

    // A browser-shaped subscription: a real P-256 point and a 16-byte secret,
    // so the library really encrypts and signs.
    private static StoredSubscription BrowserSubscription()
    {
        using var ec = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        var q = ec.ExportParameters(includePrivateParameters: false).Q;
        return new StoredSubscription("https://push.example.com/send/abc", B64Url([0x04, .. q.X!, .. q.Y!]), B64Url(RandomNumberGenerator.GetBytes(16)));
    }

    [Theory]
    [InlineData(HttpStatusCode.Created, PushOutcome.Delivered)]
    [InlineData(HttpStatusCode.Gone, PushOutcome.Gone)]
    [InlineData(HttpStatusCode.NotFound, PushOutcome.Gone)]
    [InlineData(HttpStatusCode.Forbidden, PushOutcome.Failed)]
    [InlineData(HttpStatusCode.TooManyRequests, PushOutcome.Failed)]
    public async Task TheWebPushTransportSendsAVapidSignedEncryptedPush(HttpStatusCode status, PushOutcome expected)
    {
        var (pub, priv) = VapidKeys();
        var handler = new StatusHandler(status);
        using var transport = new WebPushTransport(
            new PushSettings(pub, priv, "mailto:owner@example.com", TempDb()), new HttpClient(handler), NullLogger<WebPushTransport>.Instance);

        var outcome = await transport.SendAsync(BrowserSubscription(), """{"title":"t"}""", urgent: true, CancellationToken.None);

        Assert.Equal(expected, outcome);
        var req = handler.Request!;
        Assert.Equal(HttpMethod.Post, req.Method);
        Assert.Equal("https://push.example.com/send/abc", req.RequestUri!.ToString());
        Assert.Equal("vapid", req.Headers.Authorization?.Scheme);
        Assert.Equal("high", Assert.Single(req.Headers.GetValues("Urgency")));
        Assert.Equal("aes128gcm", Assert.Single(req.Content!.Headers.ContentEncoding));
    }

    [Fact]
    public void TheWebPushTransportRejectsAMalformedKey()
    {
        var settings = new PushSettings("not-a-key", "also-not", "mailto:owner@example.com", TempDb());

        var error = Record.Exception(() =>
            new WebPushTransport(settings, new HttpClient(), NullLogger<WebPushTransport>.Instance));

        Assert.True(error is FormatException or ArgumentException, $"unexpected {error?.GetType().Name ?? "no exception"}");
    }
}

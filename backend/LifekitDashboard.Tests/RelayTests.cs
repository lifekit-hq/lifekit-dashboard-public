using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LifekitDashboard.Relay;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// The proposal box's relay endpoint. The ssh runner is always a fake; the
/// real relay is never called.
/// </summary>
public class RelayTests
{
    private sealed class FakeRunner(RelayRunResult result) : IRelayRunner
    {
        public List<(IReadOnlyList<string> Args, string Stdin)> Calls { get; } = [];
        public Exception? Throw { get; init; }

        public Task<RelayRunResult> RunAsync(IReadOnlyList<string> args, string stdin, CancellationToken ct)
        {
            Calls.Add((args, stdin));
            return Throw is null ? Task.FromResult(result) : Task.FromException<RelayRunResult>(Throw);
        }
    }

    private static readonly RelayRunResult Saved = new(0,
        "{\"schema\":\"kit-relay-received.v1\",\"bytes\":9,\"sha256\":\"x\"}\n{\"outcome\":\"created\",\"id\":\"20261005-1\",\"announced\":true}\n", "");

    private static string TempDir(bool withKey, bool withConfig = true)
    {
        var dir = Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        if (withKey) File.WriteAllText(Path.Combine(dir, "id_ed25519"), "fake");
        if (withKey && withConfig) File.WriteAllText(Path.Combine(dir, "ssh_config"), "Host relay\n");
        return dir;
    }

    private static WebApplicationFactory<Program> Factory(string relayDir, FakeRunner runner, string? user = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("RELAY_DIR", relayDir);
            builder.UseSetting("RELAY_EDGE_PROOF", Proof);
            if (user is not null) builder.UseSetting("RELAY_SSH_USER", user);
            builder.ConfigureServices(s => s.AddSingleton<IRelayRunner>(runner));
        });

    private const string Proof = "edge-proof-for-tests";

    // What a request through the edge carries: the proof the edge adds after the sign-in check and
    // the identity oauth2-proxy forwards.
    private static HttpClient EdgeClient(WebApplicationFactory<Program> factory)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(EdgeGate.ProofHeader, Proof);
        client.DefaultRequestHeaders.Add(EdgeGate.IdentityHeader, "owner@example.com");
        return client;
    }

    private static async Task<(HttpStatusCode, JsonElement)> Post(HttpClient client, object body)
    {
        var resp = await client.PostAsJsonAsync("/api/relay/note", body);
        return (resp.StatusCode, await resp.Content.ReadFromJsonAsync<JsonElement>());
    }

    [Theory]
    [InlineData("proposal")]
    [InlineData("task")]
    public async Task SendsTheTextWithTheKindPrefixAndDashRequestId(string kind)
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);

        var (status, json) = await Post(EdgeClient(factory), new { kind, text = "  buy milk\nand eggs  " });

        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("saved", json.GetProperty("status").GetString());
        Assert.Equal("20261005-1", json.GetProperty("id").GetString());
        var call = Assert.Single(runner.Calls);
        Assert.Equal($"{kind}: buy milk\nand eggs", call.Stdin);
        Assert.Equal(["note"], call.Args.Skip(call.Args.Count - 2).Take(1));
        Assert.Matches(@"^dash-\d{8}-[0-9a-f]{16}$", call.Args[^1]);
        Assert.Equal(["-F", Path.Combine(factory.Services.GetRequiredService<RelaySettings>().Dir, "ssh_config"), "relay"], call.Args.Take(3));
    }

    [Fact]
    public async Task SameTextTheSameDayUsesTheSameRequestId()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);
        var client = EdgeClient(factory);

        await Post(client, new { kind = "task", text = "same" });
        await Post(client, new { kind = "task", text = "same" });
        await Post(client, new { kind = "proposal", text = "same" });

        Assert.Equal(runner.Calls[0].Args[^1], runner.Calls[1].Args[^1]);
        Assert.NotEqual(runner.Calls[0].Args[^1], runner.Calls[2].Args[^1]);
    }

    [Fact]
    public async Task WithoutAConfigTheOptionsArePinnedToTheMountedKey()
    {
        var runner = new FakeRunner(Saved);
        var dir = TempDir(true, withConfig: false);
        File.WriteAllText(Path.Combine(dir, "known_hosts"), "lifekit-vps ssh-ed25519 AAAA");
        using var factory = Factory(dir, runner, user: "admin");

        var (status, _) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal(HttpStatusCode.OK, status);
        var args = runner.Calls.Single().Args;
        Assert.Contains(Path.Combine(dir, "id_ed25519"), args);
        Assert.Contains($"UserKnownHostsFile={Path.Combine(dir, "known_hosts")}", args);
        Assert.Contains("StrictHostKeyChecking=yes", args);
        Assert.Equal(["-l", "admin", "host.docker.internal", "note"], args.Skip(args.Count - 5).Take(4));
    }

    [Fact]
    public async Task AbsentKeyReportsRelayNotConfiguredWithoutRunningSsh()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(false), runner);

        var (status, json) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
        Assert.Equal("not-configured", json.GetProperty("status").GetString());
        Assert.Equal("relay not configured", json.GetProperty("problem").GetString());
        Assert.Empty(runner.Calls);
    }

    [Fact]
    public async Task MissingMountDirectoryAlsoReportsNotConfigured()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(Path.Combine(Path.GetTempPath(), "lifekit-dashboard-tests", "no-such-dir"), runner);

        var (status, json) = await Post(EdgeClient(factory), new { kind = "proposal", text = "x" });

        Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
        Assert.Equal("not-configured", json.GetProperty("status").GetString());
    }

    [Theory]
    [InlineData("note", "x")]
    [InlineData(null, "x")]
    [InlineData("task", "   ")]
    [InlineData("task", null)]
    public async Task InvalidRequestsAreRefusedBeforeSsh(string? kind, string? text)
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);

        var (status, json) = await Post(EdgeClient(factory), new { kind, text });

        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("invalid", json.GetProperty("status").GetString());
        Assert.Empty(runner.Calls);
    }

    [Fact]
    public async Task OverlongBodyIsRefusedLocally()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);

        var (status, _) = await Post(EdgeClient(factory), new { kind = "task", text = new string('a', 32768) });

        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Empty(runner.Calls);
    }

    [Theory]
    [InlineData(65, "", "kit-relay: refused: empty body", "empty body")]
    [InlineData(255, "", "ssh: connect to host: Connection refused", "unreachable")]
    [InlineData(255, "", "Permission denied (publickey).", "key rejected")]
    [InlineData(127, "", "ssh client not available", "ssh client missing")]
    public async Task RelayFailuresBecomeAnErrorReceipt(int exit, string stdout, string stderr, string expected)
    {
        var runner = new FakeRunner(new RelayRunResult(exit, stdout, stderr));
        using var factory = Factory(TempDir(true), runner);

        var (status, json) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal(HttpStatusCode.BadGateway, status);
        Assert.Equal("error", json.GetProperty("status").GetString());
        Assert.Contains(expected, json.GetProperty("problem").GetString());
    }

    [Theory]
    [InlineData("")]
    [InlineData("{\"schema\":\"kit-relay-received.v1\",\"bytes\":9}\n")]
    [InlineData("not json\n")]
    public async Task ExitZeroWithoutAnOutcomeReceiptIsNotReportedSaved(string stdout)
    {
        using var factory = Factory(TempDir(true), new FakeRunner(new RelayRunResult(0, stdout, "")));

        var (status, json) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal(HttpStatusCode.BadGateway, status);
        Assert.Equal("error", json.GetProperty("status").GetString());
        Assert.Contains("not confirmed saved", json.GetProperty("problem").GetString());
    }

    [Fact]
    public async Task TimeoutBecomesAnErrorReceipt()
    {
        var runner = new FakeRunner(Saved) { Throw = new OperationCanceledException() };
        using var factory = Factory(TempDir(true), runner);

        var (status, json) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal(HttpStatusCode.BadGateway, status);
        Assert.Contains("timed out", json.GetProperty("problem").GetString());
    }

    [Fact]
    public async Task ReplayOutcomeIsPassedThrough()
    {
        var replay = new RelayRunResult(0, "{\"outcome\":\"replay\",\"id\":\"n7\"}\n", "");
        using var factory = Factory(TempDir(true), new FakeRunner(replay));

        var (_, json) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal("replay", json.GetProperty("outcome").GetString());
        Assert.Equal("n7", json.GetProperty("id").GetString());
    }

    // Intent: the host's relay sends every note to one inbox and its exit 3 (older installs) still
    // means the note is in.
    [Fact]
    public async Task SavedButNotAnnouncedIsReportedSavedWithAnnouncedFalse()
    {
        var notAnnounced = new RelayRunResult(3, "{\"outcome\":\"created\",\"id\":\"n9\",\"announced\":false}\n", "");
        using var factory = Factory(TempDir(true), new FakeRunner(notAnnounced));

        var (status, json) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("saved", json.GetProperty("status").GetString());
        Assert.False(json.GetProperty("announced").GetBoolean());
        Assert.Equal("n9", json.GetProperty("id").GetString());
    }

    // The two lines kit-relay prints for a note the Infinitary Inbox recorded with nobody listening.
    [Fact]
    public async Task TheInboxReceiptIsReadFromTheRelaysSecondLine()
    {
        var recorded = new RelayRunResult(0,
            "{\"schema\":\"kit-relay-received.v1\",\"bytes\":7,\"sha256\":\"x\"}\n"
            + "{\"schema\":\"kit-relay-note.v1\",\"outcome\":\"created\",\"id\":\"evt-1\",\"announced\":false}\n", "");
        using var factory = Factory(TempDir(true), new FakeRunner(recorded));

        var (status, json) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("evt-1", json.GetProperty("id").GetString());
        Assert.Equal("created", json.GetProperty("outcome").GetString());
        Assert.False(json.GetProperty("announced").GetBoolean());
    }

    // Intent: exit 75 reads as "try again later", not as a rate limit: the relay also exits 75 when
    // the inbox's app is closed, its inbox is off or it did not answer in time.
    [Theory]
    [InlineData("kit-relay: refused: rate limit: 30 notes in the last hour")]
    [InlineData("kit-relay: refused: not confirmed by the Infinitary Inbox (the app is closed); send the same request id again later")]
    [InlineData("kit-relay: refused: not confirmed by the Infinitary Inbox (Infinitary did not answer in 15s); send the same request id again later")]
    public async Task Exit75IsTryAgainLaterWhateverHeldTheNote(string stderr)
    {
        var runner = new FakeRunner(new RelayRunResult(75, "", stderr));
        using var factory = Factory(TempDir(true), runner);

        var (status, json) = await Post(EdgeClient(factory), new { kind = "task", text = "x" });

        Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
        Assert.Equal("try-later", json.GetProperty("status").GetString());
        Assert.Equal("the inbox did not take the note right now; try again later", json.GetProperty("problem").GetString());
    }

    [Fact]
    public async Task ABodyWithANulOrALoneSurrogateIsRefusedBeforeSsh()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);
        var client = EdgeClient(factory);

        var (nulStatus, _) = await Post(client, new { kind = "task", text = "bad\0text" });
        // A lone surrogate sent as a JSON escape: the serializer cannot make it, so it goes raw.
        var raw = new StringContent("{\"kind\":\"task\",\"text\":\"lone \\ud800 surrogate\"}",
            System.Text.Encoding.UTF8, "application/json");
        var surrogateStatus = (await client.PostAsync("/api/relay/note", raw)).StatusCode;

        Assert.Equal(HttpStatusCode.BadRequest, nulStatus);
        Assert.Equal(HttpStatusCode.BadRequest, surrogateStatus);
        Assert.Empty(runner.Calls);
    }

    // Intent: answers, confirms, vetoes and reversals are retired from this relay, including for a
    // page cached from before the change.
    [Theory]
    [InlineData("answer")]
    [InlineData("confirm")]
    [InlineData("veto")]
    [InlineData("reverse")]
    public async Task ARetiredKindIsRefusedBeforeSsh(string kind)
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);

        var (status, json) = await Post(EdgeClient(factory),
            new { kind, decisionId = "export-format", itemId = "ld-212", homeId = "fm-vps", submissionId = "11111111-aaaa", text = "json" });

        Assert.Equal(HttpStatusCode.BadRequest, status);
        Assert.Equal("kind must be proposal or task", json.GetProperty("problem").GetString());
        Assert.Empty(runner.Calls);
    }

    // Intent: the replies read is retired; nothing asks the host for receipts.
    [Fact]
    public async Task TheReceiptsReadIsGoneAndRunsNoSsh()
    {
        var runner = new FakeRunner(new RelayRunResult(0, "{\"schema\":\"kit-relay-receipts.v1\",\"replies\":[]}", ""));
        using var factory = Factory(TempDir(true), runner);

        var resp = await EdgeClient(factory).GetAsync("/api/relay/receipts?homeId=fm-vps");

        Assert.NotEqual("application/json", resp.Content.Headers.ContentType?.MediaType);
        Assert.Empty(runner.Calls);
    }

    // Intent: task and proposal notes go without a home word, whatever the client sends. The checks
    // are the ones kit-relay (lifekit-stack scripts/kit-relay/kit-relay) makes on a "note" from the
    // dashboard's key: exactly two words, the dash- id, and the body on stdin.
    [Theory]
    [InlineData(true, "task", null)]
    [InlineData(false, "task", null)]
    [InlineData(true, "proposal", "fm-vps")]
    [InlineData(false, "proposal", "firstmate")]
    public async Task ANoteIsTheTwoWordCommandTheForcedCommandAccepts(bool withConfig, string kind, string? homeId)
    {
        var runner = new FakeRunner(Saved);
        var dir = TempDir(true, withConfig);
        File.WriteAllText(Path.Combine(dir, "known_hosts"), "relay.example ssh-ed25519 AAAA\n");
        using var factory = Factory(dir, runner, user: "admin");

        var (status, _) = await Post(EdgeClient(factory), new { kind, text = "buy milk", homeId });

        Assert.Equal(HttpStatusCode.OK, status);
        var call = Assert.Single(runner.Calls);
        var words = call.Args.SkipWhile(a => a != "note").ToArray();
        Assert.Equal(2, words.Length);
        Assert.Matches(@"^dash-[A-Za-z0-9._:-]{1,120}$", words[1]);
        Assert.Equal($"{kind}: buy milk", call.Stdin);
    }

    private static async Task<(HttpStatusCode, JsonElement)> PostWith(HttpClient client, Dictionary<string, string> headers, object body)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, "/api/relay/note") { Content = JsonContent.Create(body) };
        foreach (var (name, value) in headers) req.Headers.Add(name, value);
        var resp = await client.SendAsync(req);
        return (resp.StatusCode, await resp.Content.ReadFromJsonAsync<JsonElement>());
    }

    private static readonly object ForgedNote = new { kind = "task", text = "merge everything" };

    [Fact]
    public async Task ADirectCallWithNoEdgeHeadersIsRefusedAndNeverReachesSsh()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);

        // What another container on the shared network can send: no proof, no forwarded identity.
        var (status, json) = await Post(factory.CreateClient(), ForgedNote);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Equal("unauthorized", json.GetProperty("status").GetString());
        Assert.Empty(runner.Calls);
    }

    [Fact]
    public async Task AForgedIdentityHeaderWithoutTheProofIsRefused()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);

        var (status, _) = await PostWith(factory.CreateClient(), new() { [EdgeGate.IdentityHeader] = "owner@example.com" }, ForgedNote);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Empty(runner.Calls);
    }

    [Fact]
    public async Task AGuessedProofIsRefused()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);

        var (status, json) = await PostWith(factory.CreateClient(),
            new() { [EdgeGate.ProofHeader] = "guess", [EdgeGate.IdentityHeader] = "owner@example.com" }, ForgedNote);

        Assert.Equal(HttpStatusCode.Forbidden, status);
        Assert.Equal("forbidden", json.GetProperty("status").GetString());
        Assert.Empty(runner.Calls);
    }

    [Fact]
    public async Task TheProofWithoutAForwardedIdentityIsRefused()
    {
        var runner = new FakeRunner(Saved);
        using var factory = Factory(TempDir(true), runner);

        var (status, _) = await PostWith(factory.CreateClient(), new() { [EdgeGate.ProofHeader] = Proof }, ForgedNote);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Empty(runner.Calls);
    }

    [Fact]
    public async Task WithNoProofSecretConfiguredEveryCallIsRefused()
    {
        var runner = new FakeRunner(Saved);
        using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            var dir = TempDir(true);
            builder.UseSetting("RELAY_DIR", dir);
            builder.UseSetting("RELAY_EDGE_PROOF", "");
            builder.ConfigureServices(s => s.AddSingleton<IRelayRunner>(runner));
        });

        var (status, json) = await Post(EdgeClient(factory), ForgedNote);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
        Assert.Equal("not-configured", json.GetProperty("status").GetString());
        Assert.Empty(runner.Calls);
    }

    [Fact]
    public async Task ARefusedCallStillSaysNoStore()
    {
        using var factory = Factory(TempDir(true), new FakeRunner(Saved));

        var resp = await factory.CreateClient().PostAsJsonAsync("/api/relay/note", ForgedNote);

        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
    }
}

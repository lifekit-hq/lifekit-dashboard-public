using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LifekitDashboard.People;
using LifekitDashboard.Relay;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// The People page's proxy to people-serve. The service is always a fake handler; nothing leaves
/// the test process.
/// </summary>
public class PeopleTests
{
    private const string Proof = "edge-proof-for-tests";
    private const string Secret = "shared-secret-for-tests";

    private sealed class FakeService(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler
    {
        public List<(HttpMethod Method, string Target, IReadOnlyDictionary<string, string> Headers, string Body)> Calls { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var headers = request.Headers.ToDictionary(h => h.Key, h => string.Join(",", h.Value), StringComparer.OrdinalIgnoreCase);
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct);
            Calls.Add((request.Method, request.RequestUri!.PathAndQuery, headers, body));
            return answer(request);
        }
    }

    private static HttpResponseMessage Json(HttpStatusCode status, string json) =>
        new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    private static WebApplicationFactory<Program> Factory(FakeService service, string? secret = Secret, string? url = null) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("RELAY_EDGE_PROOF", Proof);
            builder.UseSetting("PEOPLE_SERVE_SECRET", secret ?? "");
            if (url is not null) builder.UseSetting("PEOPLE_SERVE_URL", url);
            builder.ConfigureServices(s => s.AddHttpClient<PeopleClient>().ConfigurePrimaryHttpMessageHandler(() => service));
        });

    private static HttpClient EdgeClient(WebApplicationFactory<Program> factory, string email = "owner@example.com")
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(EdgeGate.ProofHeader, Proof);
        client.DefaultRequestHeaders.Add(EdgeGate.IdentityHeader, email);
        return client;
    }

    private static async Task<JsonElement> Body(HttpResponseMessage response) => await response.Content.ReadFromJsonAsync<JsonElement>();

    [Fact]
    public async Task ListsPeopleWithTheSecretAndTheGatesEmail()
    {
        var service = new FakeService(_ => Json(HttpStatusCode.OK, """{"people":[{"email":"a@example.com","rights":["finance-sentry"]}],"tailnet_configured":true}"""));
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).GetAsync("/api/people");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("a@example.com", (await Body(resp)).GetProperty("people")[0].GetProperty("email").GetString());
        var call = Assert.Single(service.Calls);
        Assert.Equal(HttpMethod.Get, call.Method);
        Assert.Equal("/v1/people", call.Target);
        Assert.Equal(Secret, call.Headers["X-People-Secret"]);
        Assert.Equal("owner@example.com", call.Headers["X-Auth-Request-Email"]);
    }

    [Fact]
    public async Task RightsAreFetchedFromTheCatalogRoute()
    {
        var service = new FakeService(_ => Json(HttpStatusCode.OK, """{"rights":[{"id":"finance-sentry","name":"Finance Sentry","port":4200}]}"""));
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).GetAsync("/api/people/rights");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("/v1/rights", Assert.Single(service.Calls).Target);
    }

    [Fact]
    public async Task TheOwnersEmailComesFromTheGateNeverFromTheRequestBodyOrQuery()
    {
        var service = new FakeService(_ => Json(HttpStatusCode.OK, """{"ok":true,"email":"new@example.com","output":["done"]}"""));
        using var factory = Factory(service);
        var client = EdgeClient(factory, "gate-owner@example.com");

        // A browser can send any body or query; only the gate's header is the owner.
        var resp = await client.PostAsync("/api/people/invite?actor=evil@example.com&email=evil@example.com",
            new StringContent("""{"email":"new@example.com","rights":["finance-sentry"],"send":true,"invite_url":"https://login.tailscale.com/uinv/x","actor":"evil@example.com","owner":"evil@example.com","X-Auth-Request-Email":"evil@example.com"}""",
                Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var call = Assert.Single(service.Calls);
        Assert.Equal("/v1/people/invite", call.Target);
        Assert.Equal("gate-owner@example.com", call.Headers["X-Auth-Request-Email"]);
        var sent = JsonDocument.Parse(call.Body).RootElement;
        Assert.Equal(["email", "invite_url", "rights", "send"], sent.EnumerateObject().Select(p => p.Name).Order().ToArray());
        Assert.Equal("new@example.com", sent.GetProperty("email").GetString());
        Assert.True(sent.GetProperty("send").GetBoolean());
        Assert.DoesNotContain("evil", call.Body);
    }

    [Fact]
    public async Task AListIsNotNarrowedByAClientQuery()
    {
        var service = new FakeService(_ => Json(HttpStatusCode.OK, """{"people":[]}"""));
        using var factory = Factory(service);

        await EdgeClient(factory).GetAsync("/api/people?email=someone@example.com");

        Assert.Equal("/v1/people", Assert.Single(service.Calls).Target);
    }

    [Fact]
    public async Task ResendForwardsItsFieldsAndNotSend()
    {
        var service = new FakeService(_ => Json(HttpStatusCode.OK, """{"ok":true,"output":["sent"]}"""));
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).PostAsJsonAsync("/api/people/resend", new { email = "a@example.com", rights = new[] { "backstage" }, send = false });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var call = Assert.Single(service.Calls);
        Assert.Equal("/v1/people/resend", call.Target);
        Assert.Equal(["email", "rights"], JsonDocument.Parse(call.Body).RootElement.EnumerateObject().Select(p => p.Name).Order().ToArray());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public async Task WithoutTheSecretNothingIsCalledAndTheListSaysNotEnabled(string? secret)
    {
        var service = new FakeService(_ => throw new InvalidOperationException("must not be called"));
        using var factory = Factory(service, secret);
        var client = EdgeClient(factory);

        var list = await client.GetAsync("/api/people");
        var rights = await client.GetAsync("/api/people/rights");
        var invite = await client.PostAsJsonAsync("/api/people/invite", new { email = "a@example.com", rights = new[] { "backstage" } });

        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        Assert.Equal("not-enabled", (await Body(list)).GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.OK, rights.StatusCode);
        Assert.Equal("not-enabled", (await Body(rights)).GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, invite.StatusCode);
        Assert.Equal("not-enabled", (await Body(invite)).GetProperty("status").GetString());
        Assert.Empty(service.Calls);
    }

    [Fact]
    public async Task ABaseUrlThatIsNotHttpIsNotEnabled()
    {
        var service = new FakeService(_ => throw new InvalidOperationException("must not be called"));
        using var factory = Factory(service, url: "people-serve:8095");

        var resp = await EdgeClient(factory).GetAsync("/api/people");

        Assert.Equal("not-enabled", (await Body(resp)).GetProperty("status").GetString());
        Assert.Empty(service.Calls);
    }

    [Fact]
    public async Task AServiceThatCannotBeReachedIsNotEnabledNotAnError()
    {
        var service = new FakeService(_ => throw new HttpRequestException("Name or service not known"));
        using var factory = Factory(service);
        var client = EdgeClient(factory);

        var list = await client.GetAsync("/api/people");
        var invite = await client.PostAsJsonAsync("/api/people/invite", new { email = "a@example.com", rights = new[] { "backstage" } });

        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        Assert.Equal("not-enabled", (await Body(list)).GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, invite.StatusCode);
        Assert.Equal("not-enabled", (await Body(invite)).GetProperty("status").GetString());
    }

    [Fact]
    public async Task AServiceWithoutItsHostYetIsNotEnabledToo()
    {
        var service = new FakeService(_ => Json(HttpStatusCode.ServiceUnavailable, """{"ok":false,"error":{"code":"not_configured","message":"PEOPLE_HOST is not set"}}"""));
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).GetAsync("/api/people");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("not-enabled", (await Body(resp)).GetProperty("status").GetString());
    }

    [Theory]
    [InlineData(400, "unknown_right")]
    [InlineData(403, "forbidden")]
    [InlineData(502, "failed")]
    [InlineData(500, "internal")]
    public async Task TheServicesOwnRefusalsPassThroughWithTheirStatus(int status, string code)
    {
        var json = $$$"""{"ok":false,"error":{"code":"{{{code}}}","message":"nope","output":["step one"]}}""";
        var service = new FakeService(_ => Json((HttpStatusCode)status, json));
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).PostAsJsonAsync("/api/people/invite", new { email = "a@example.com", rights = new[] { "x" } });

        Assert.Equal(status, (int)resp.StatusCode);
        var error = (await Body(resp)).GetProperty("error");
        Assert.Equal(code, error.GetProperty("code").GetString());
        Assert.Equal("step one", error.GetProperty("output")[0].GetString());
    }

    [Fact]
    public async Task AWrongSecretIsABadGatewayNotASignInFailure()
    {
        var service = new FakeService(_ => Json(HttpStatusCode.Unauthorized, """{"ok":false,"error":{"code":"unauthorized","message":"no"}}"""));
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).GetAsync("/api/people");

        Assert.Equal(HttpStatusCode.BadGateway, resp.StatusCode);
        Assert.Equal("upstream_unauthorized", (await Body(resp)).GetProperty("error").GetProperty("code").GetString());
    }

    [Fact]
    public async Task AnAnswerThatIsNotJsonIsABadGateway()
    {
        var service = new FakeService(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>proxy error</html>") });
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).GetAsync("/api/people");

        Assert.Equal(HttpStatusCode.BadGateway, resp.StatusCode);
        Assert.Equal("bad_upstream", (await Body(resp)).GetProperty("error").GetProperty("code").GetString());
    }

    [Fact]
    public async Task ASlowServiceIsATimeoutThatWarnsTheInviteMayHaveGoneThrough()
    {
        var service = new FakeService(_ => throw new TaskCanceledException("timeout"));
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).PostAsJsonAsync("/api/people/invite", new { email = "a@example.com", rights = new[] { "x" } });

        Assert.Equal(HttpStatusCode.BadGateway, resp.StatusCode);
        var error = (await Body(resp)).GetProperty("error");
        Assert.Equal("timeout", error.GetProperty("code").GetString());
        Assert.Contains("check the list", error.GetProperty("message").GetString());
    }

    [Theory]
    [InlineData("not json")]
    [InlineData("[1,2]")]
    [InlineData("")]
    public async Task ABodyThatIsNotAJsonObjectIsRefusedBeforeTheService(string body)
    {
        var service = new FakeService(_ => throw new InvalidOperationException("must not be called"));
        using var factory = Factory(service);

        var resp = await EdgeClient(factory).PostAsync("/api/people/invite", new StringContent(body, Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Equal("bad_request", (await Body(resp)).GetProperty("error").GetProperty("code").GetString());
        Assert.Empty(service.Calls);
    }

    [Fact]
    public async Task ABodyOverEightKibIsRefusedBeforeTheService()
    {
        var service = new FakeService(_ => throw new InvalidOperationException("must not be called"));
        using var factory = Factory(service);
        var big = $$"""{"email":"a@example.com","rights":[],"invite_url":"{{new string('x', 9000)}}"}""";

        var resp = await EdgeClient(factory).PostAsync("/api/people/invite", new StringContent(big, Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, resp.StatusCode);
        Assert.Empty(service.Calls);
    }

    [Fact]
    public async Task OnlyTheEdgeMayAsk()
    {
        var service = new FakeService(_ => throw new InvalidOperationException("must not be called"));
        using var factory = Factory(service);

        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/people")).StatusCode);

        using var wrong = factory.CreateClient();
        wrong.DefaultRequestHeaders.Add(EdgeGate.ProofHeader, "not-the-proof");
        wrong.DefaultRequestHeaders.Add(EdgeGate.IdentityHeader, "owner@example.com");
        Assert.Equal(HttpStatusCode.Forbidden, (await wrong.PostAsJsonAsync("/api/people/invite", new { email = "a@example.com", rights = new[] { "x" } })).StatusCode);

        Assert.Empty(service.Calls);
    }

    [Fact]
    public async Task WithoutAnEdgeProofConfiguredEveryCallIsRefused()
    {
        var service = new FakeService(_ => throw new InvalidOperationException("must not be called"));
        using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("PEOPLE_SERVE_SECRET", Secret);
            builder.ConfigureServices(s => s.AddHttpClient<PeopleClient>().ConfigurePrimaryHttpMessageHandler(() => service));
        });
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(EdgeGate.ProofHeader, Proof);
        client.DefaultRequestHeaders.Add(EdgeGate.IdentityHeader, "owner@example.com");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await client.GetAsync("/api/people")).StatusCode);
        Assert.Empty(service.Calls);
    }
}

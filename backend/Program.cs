using LifekitDashboard;
using LifekitDashboard.Machine;
using LifekitDashboard.Observability;
using LifekitDashboard.People;
using LifekitDashboard.Preferences;
using LifekitDashboard.Push;
using LifekitDashboard.Relay;
using Microsoft.Extensions.Logging.Console;
using OpenTelemetry.Metrics;

// Serves the static links page (the compiled SPA in wwwroot), GET /api/fleet
// (the fleet publisher's summary, read-only), web push of fleet transitions
// (on only when the VAPID keys are set), the signed-in user's appearance
// preferences, the People page's proxy and the platform contract
// (lifekit-stack docs/platform-contract.md): anonymous /healthz + /readyz,
// /metrics in Prometheus text, and one JSON object per stdout log line
// carrying the request's trace id. The deploy runs lifekit-stack's checker
// against this container.
const string Version = "0.19.0"; // x-release-please-version

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton(TimeProvider.System);

builder.Logging.ClearProviders();
builder.Logging.AddConsole(o => o.FormatterName = JsonConsoleFormatter.FormatterName);
builder.Logging.AddConsoleFormatter<JsonConsoleFormatter, ConsoleFormatterOptions>();

builder.Services.AddOpenTelemetry()
    .WithMetrics(metrics => metrics
        // One host's metric streams hold a point table sized by this limit (default 2000) that
        // outlives the host, so each test host kept ~4 MB and the suite outgrew a 2 GB container.
        // Routes x methods x statuses here stay well under 256.
        .AddView("*", new MetricStreamConfiguration { CardinalityLimit = 256 })
        .AddAspNetCoreInstrumentation()
        .AddRuntimeInstrumentation()
        .AddPrometheusExporter());

builder.Services.AddSingleton<ReadinessCheck>();
builder.Services.AddSingleton(sp => new FleetSummary(
    sp.GetRequiredService<IConfiguration>()["FLEET_SUMMARY_PATH"] ?? FleetSummary.DefaultPath));

builder.Services.AddSingleton(sp => new FleetMetrics(
    sp.GetRequiredService<IConfiguration>()["FLEET_SUMMARY_PATH"] ?? FleetSummary.DefaultPath));
builder.Services.AddSingleton(sp => new FleetQuota(
    sp.GetRequiredService<IConfiguration>()["FLEET_SUMMARY_PATH"] ?? FleetSummary.DefaultPath));
builder.Services.AddSingleton(sp => new FleetScreens(
    sp.GetRequiredService<IConfiguration>()["FLEET_SUMMARY_PATH"] ?? FleetSummary.DefaultPath));
builder.Services.AddSingleton(sp => new FleetTaken(
    sp.GetRequiredService<IConfiguration>()["FLEET_SUMMARY_PATH"] ?? FleetSummary.DefaultPath));
builder.Services.AddSingleton(sp => new FleetJournal(
    sp.GetRequiredService<IConfiguration>()["FLEET_SUMMARY_PATH"] ?? FleetSummary.DefaultPath));

// Web push: the watcher diffs the fleet summary and pushes to the stored
// subscriptions. Everything resolves lazily, so with no VAPID keys nothing
// opens the store or builds a push client and the app runs as before.
builder.Services.AddSingleton(sp => PushSettings.From(sp.GetRequiredService<IConfiguration>()));
builder.Services.AddSingleton(sp => new SubscriptionStore(sp.GetRequiredService<PushSettings>().DbPath));
builder.Services.AddSingleton<IPushTransport>(sp => new WebPushTransport(
    sp.GetRequiredService<PushSettings>(),
    new HttpClient(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) }) { Timeout = TimeSpan.FromSeconds(10) },
    sp.GetRequiredService<ILogger<WebPushTransport>>()));
builder.Services.AddSingleton<PushDispatcher>();
builder.Services.AddHostedService<FleetPushWatcher>();

// The proposal box: notes to the captain inbox over the kit-relay
// forced command, with the dashboard's own key (absent = "relay not configured").
builder.Services.AddSingleton(sp => RelaySettings.From(sp.GetRequiredService<IConfiguration>()));
builder.Services.AddSingleton<IRelayRunner, SshRelayRunner>();
builder.Services.AddSingleton(sp => EdgeSettings.From(sp.GetRequiredService<IConfiguration>()));

// The People page's service (lifekit-stack people-serve, internal network): the dashboard holds no
// Tailscale, Logto or SMTP secret, only the shared secret that reaches it. No secret = not enabled.
builder.Services.AddSingleton(sp => PeopleSettings.From(sp.GetRequiredService<IConfiguration>()));
builder.Services.AddHttpClient<PeopleClient>((sp, http) =>
{
    var settings = sp.GetRequiredService<PeopleSettings>();
    http.BaseAddress = settings.BaseUrl;
    // An invite runs Logto, the tailnet policy and the mail in one call.
    http.Timeout = TimeSpan.FromSeconds(60);
});

// Per-user preferences (appearance) for the app-shell standard: a table in the
// push store's SQLite file, created on first use, keyed by the edge identity.
builder.Services.AddSingleton(sp => new PreferencesStore(sp.GetRequiredService<PushSettings>().DbPath));

// Machine reads: the fleet-agent token (lifekit-stack Logto), checked on the three fleet read
// endpoints only. FLEET_AGENT_ISSUER unset = every bearer is refused.
builder.Services.AddFleetAgent();

// Asset compression: the bundle in wwwroot is gzip/brotli precompressed at
// publish and served by MapStaticAssets; this covers what is not an asset
// endpoint (the SPA fallback's index.html), the API's JSON and the published
// reports (text/plain). Images (the screen-change PNGs) are already compressed
// and stay out. The bodies carry no secret beside attacker-chosen text, so the
// compression side channel does not apply.
builder.Services.AddResponseCompression(o => o.MimeTypes = ["text/html", "application/json", "text/plain"]);

var app = builder.Build();

app.UseResponseCompression();

// Liveness: the process answers. Anonymous, so the box (compose healthcheck,
// the contract checker) can probe it.
app.MapGet("/healthz", () => Results.Ok(new { status = "ok", version = Version }));

// Readiness: configured and able to serve (see ReadinessCheck). 503 with the
// reasons when not, so a deploy's wait loop prints why.
app.MapGet("/readyz", (ReadinessCheck readiness) =>
{
    var result = readiness.Evaluate();
    return result.Ready
        ? Results.Ok(new { status = "ready" })
        : Results.Json(new { status = "not ready", problems = result.Problems }, statusCode: 503);
});

// The fleet view's one data source: the publisher's home summary, passed
// through untouched. 404 until the publisher has written it, 503 when what is
// there cannot be used; the page renders both as "no fleet data".
app.MapGet("/api/fleet", (FleetSummary fleet, HttpContext ctx) =>
{
    var result = fleet.Read();
    ctx.Response.Headers.CacheControl = "no-store";
    return result.Status switch
    {
        FleetSummaryStatus.Ok => Results.Content(result.Json!, "application/json"),
        FleetSummaryStatus.Missing => Results.Json(new { status = "missing", problem = result.Problem }, statusCode: 404),
        _ => Results.Json(new { status = "unreadable", problem = result.Problem }, statusCode: 503),
    };
}).AddEndpointFilter<FleetAgentRead>();

// The fleet health chart's data: the publisher's metrics/daily.jsonl, last row per
// (date, home) over the last `days` UTC days (default 30, at most 366). A missing or
// malformed file is an empty series with 200: the chart says "no history yet".
app.MapGet("/api/fleet/metrics", (string? days, FleetMetrics metrics, TimeProvider time, HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    var window = FleetMetrics.ClampDays(days);
    var today = DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime);
    return Results.Json(new { schema = FleetMetrics.RowSchema, days = window, rows = metrics.Read(window, today) });
}).AddEndpointFilter<FleetAgentRead>();

// The quota card's data: the publisher's sanitised quota copy (metrics/quota.jsonl, the last
// `days` days of hourly samples per account slot, and metrics/quota-snapshot.json). Slot numbers,
// percentages and reset or forecast times only, re-read into a fixed shape so no account
// identifier can pass through. A missing or old copy is `status: "empty"` or `"stale"` with 200.
app.MapGet("/api/fleet/quota", (string? days, FleetQuota quota, TimeProvider time, HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.Json(quota.Read(FleetQuota.ClampDays(days), time.GetUtcNow()));
}).AddEndpointFilter<FleetAgentRead>();

// The screen-change pull feed: the open pull requests whose diff changes a screen baseline, each
// with the before and after image of every changed screen (docs/SCREEN-CHANGES.md). Re-read into a
// fixed shape; nothing is pushed for these, and a missing or malformed file is an empty list.
app.MapGet("/api/fleet/screens", (FleetScreens screens, HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.Json(screens.Read());
});

// The "Taken for you" pull feed: what the fleet did under a standing ruling instead of asking, one
// line each, newest first. Re-read into a fixed shape; nothing is pushed for it, and a missing or
// malformed file is an empty list.
app.MapGet("/api/fleet/taken", (FleetTaken taken, HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.Json(taken.Read());
});

// The daily activity journal (the last N days, default 14) and the latest retro board's link. Read
// only; "unavailable" values stay that string, a missing file is an empty list.
app.MapGet("/api/fleet/journal", (FleetJournal journal, HttpContext ctx, int? days) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.Json(journal.Read(days ?? FleetJournal.DefaultDays));
});

// The retro board's text, plain so the browser shows it instead of downloading a .md file.
app.MapGet("/api/fleet/journal/retro/{name}.md", (string name, FleetJournal journal, HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    ctx.Response.Headers.XContentTypeOptions = "nosniff";
    return journal.RetroPath(name) is { } file
        ? Results.File(file, "text/plain; charset=utf-8")
        : Results.Json(new { status = "missing" }, statusCode: 404);
});

// One of those images, only when the feed lists it for that item.
app.MapGet("/api/fleet/screens/{id}/{file}", (string id, string file, FleetScreens screens, HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    ctx.Response.Headers.XContentTypeOptions = "nosniff";
    return screens.ImagePath(id, file) is { } path
        ? Results.File(path, "image/png")
        : Results.Json(new { status = "missing" }, statusCode: 404);
});

// A finished report the publisher copied beside the summary (the summary's
// landed[].report_url is relative to /api/fleet; the page resolves it to here).
// Plain text, so the browser shows it instead of downloading a .md file.
app.MapGet("/api/reports/{id}/report.md", (string id, FleetSummary fleet, HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    ctx.Response.Headers.XContentTypeOptions = "nosniff";
    return fleet.ReportPath(id) is { } file
        ? Results.File(file, "text/plain; charset=utf-8")
        : Results.Json(new { status = "missing" }, statusCode: 404);
});

// GET /api/push/key, POST /api/push/subscribe, POST /api/push/unsubscribe.
app.MapPush();

// POST /api/relay/note.
app.MapRelay();

// GET /api/people, GET /api/people/rights, POST /api/people/invite, POST /api/people/resend.
app.MapPeople();

// GET and PATCH /api/me/preferences.
app.MapPreferences();

app.MapPrometheusScrapingEndpoint();

// The compiled SPA, with gzip and brotli variants built at publish.
app.MapStaticAssets();

app.MapFallbackToFile("index.html");

app.Run();

public partial class Program { }

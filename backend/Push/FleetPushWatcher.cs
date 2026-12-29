using System.Text.Json;

namespace LifekitDashboard.Push;

/// <summary>
/// Reads the fleet summary every 30 seconds and pushes the transitions
/// <see cref="FleetWatch"/> finds. With push off (no VAPID keys) it logs that
/// once and never starts. With push on, the subscription store and the VAPID
/// keys are checked at start, so a bad volume or key fails the deploy.
/// A missing or unusable summary is skipped (the baseline stays), never a
/// crash; the next good read diffs against the last good one.
/// </summary>
public sealed class FleetPushWatcher(
    PushSettings settings,
    FleetSummary fleet,
    IServiceProvider services,
    ILogger<FleetPushWatcher> log) : BackgroundService
{
    public static readonly TimeSpan Interval = TimeSpan.FromSeconds(30);

    private readonly FleetWatch _watch = new();
    private PushDispatcher? _dispatcher;

    public override Task StartAsync(CancellationToken cancellationToken)
    {
        if (!settings.Enabled)
        {
            log.LogInformation("web push off: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are not all set");
            return Task.CompletedTask;
        }

        services.GetRequiredService<SubscriptionStore>().EnsureCreated();
        _dispatcher = services.GetRequiredService<PushDispatcher>();
        log.LogInformation("web push on: watching the fleet summary every {Seconds}s", Interval.TotalSeconds);
        return base.StartAsync(cancellationToken);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                await TickAsync(stoppingToken);
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested)
            {
                log.LogError(e, "fleet push tick failed");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    internal async Task TickAsync(CancellationToken ct)
    {
        var result = fleet.Read();
        if (result.Status != FleetSummaryStatus.Ok) return;

        using var doc = JsonDocument.Parse(result.Json!);
        foreach (var note in _watch.Observe(doc.RootElement))
        {
            await _dispatcher!.SendAsync(note, ct);
        }
    }
}

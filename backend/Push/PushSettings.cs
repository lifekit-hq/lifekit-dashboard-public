namespace LifekitDashboard.Push;

/// <summary>
/// Web push configuration. Push is on only when all three VAPID values are
/// set (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT from
/// /srv/dashboard/.env); otherwise the watcher never starts, nothing opens the
/// subscription store, and the push endpoints answer 404.
/// </summary>
public sealed record PushSettings(string? PublicKey, string? PrivateKey, string? Subject, string DbPath)
{
    public const string DefaultDbPath = "/var/lib/lifekit-dashboard/push.db";

    public bool Enabled =>
        !string.IsNullOrWhiteSpace(PublicKey)
        && !string.IsNullOrWhiteSpace(PrivateKey)
        && !string.IsNullOrWhiteSpace(Subject);

    public static PushSettings From(IConfiguration config) => new(
        config["VAPID_PUBLIC_KEY"],
        config["VAPID_PRIVATE_KEY"],
        config["VAPID_SUBJECT"],
        config["PUSH_DB_PATH"] is { Length: > 0 } path ? path : DefaultDbPath);
}

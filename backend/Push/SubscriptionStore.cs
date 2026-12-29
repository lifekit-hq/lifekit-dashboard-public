using Microsoft.Data.Sqlite;

namespace LifekitDashboard.Push;

/// <summary>A browser's push subscription: where to send, and the keys the
/// payload is encrypted for.</summary>
public sealed record StoredSubscription(string Endpoint, string P256dh, string Auth);

/// <summary>
/// Push subscriptions in one SQLite file (PUSH_DB_PATH, on the container's
/// file volume). One row per browser install, keyed by endpoint, so a
/// re-subscribe from the same install is an upsert.
/// </summary>
public sealed class SubscriptionStore
{
    private readonly string _connectionString;

    public SubscriptionStore(string path)
    {
        _connectionString = new SqliteConnectionStringBuilder { DataSource = path }.ToString();
    }

    public void EnsureCreated()
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            CREATE TABLE IF NOT EXISTS subscriptions (
                endpoint      TEXT PRIMARY KEY,
                p256dh        TEXT NOT NULL,
                auth          TEXT NOT NULL,
                created_epoch INTEGER NOT NULL
            )
            """;
        cmd.ExecuteNonQuery();
    }

    public void Upsert(StoredSubscription sub, long nowEpoch)
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            INSERT INTO subscriptions (endpoint, p256dh, auth, created_epoch)
            VALUES ($endpoint, $p256dh, $auth, $now)
            ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
            """;
        cmd.Parameters.AddWithValue("$endpoint", sub.Endpoint);
        cmd.Parameters.AddWithValue("$p256dh", sub.P256dh);
        cmd.Parameters.AddWithValue("$auth", sub.Auth);
        cmd.Parameters.AddWithValue("$now", nowEpoch);
        cmd.ExecuteNonQuery();
    }

    public void Remove(string endpoint)
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "DELETE FROM subscriptions WHERE endpoint = $endpoint";
        cmd.Parameters.AddWithValue("$endpoint", endpoint);
        cmd.ExecuteNonQuery();
    }

    public IReadOnlyList<StoredSubscription> All()
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT endpoint, p256dh, auth FROM subscriptions ORDER BY created_epoch";
        using var reader = cmd.ExecuteReader();
        var subs = new List<StoredSubscription>();
        while (reader.Read())
        {
            subs.Add(new StoredSubscription(reader.GetString(0), reader.GetString(1), reader.GetString(2)));
        }
        return subs;
    }

    private SqliteConnection Open()
    {
        var db = new SqliteConnection(_connectionString);
        db.Open();
        return db;
    }
}

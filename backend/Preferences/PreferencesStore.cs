using Microsoft.Data.Sqlite;

namespace LifekitDashboard.Preferences;

/// <summary>A user's appearance as stored: the choices only (theme mode, brand seed
/// <c>#rrggbb</c>, intensity 0-1), never the derived CSS.</summary>
public sealed record StoredAppearance(string Theme, string? Seed, double? Intensity);

/// <summary>
/// Per-user preferences in the push store's SQLite file (PUSH_DB_PATH, the
/// container's one writable volume), one row per signed-in account keyed by the
/// identity the edge asserts (the lower-cased oauth2-proxy email). The table is
/// created on first use, so an install that never signs in never touches it.
/// </summary>
public sealed class PreferencesStore
{
    private readonly string _connectionString;
    private readonly Lock _gate = new();
    private bool _created;

    public PreferencesStore(string path)
    {
        _connectionString = new SqliteConnectionStringBuilder { DataSource = path }.ToString();
    }

    public StoredAppearance? Get(string subject)
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT theme, seed, intensity FROM user_preferences WHERE subject = $subject";
        cmd.Parameters.AddWithValue("$subject", subject);
        using var reader = cmd.ExecuteReader();
        return reader.Read()
            ? new StoredAppearance(
                reader.GetString(0),
                reader.IsDBNull(1) ? null : reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetDouble(2))
            : null;
    }

    /// <summary>Replaces the user's appearance as a whole (an omitted seed clears it).</summary>
    public void Put(string subject, StoredAppearance appearance, long nowEpoch)
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            INSERT INTO user_preferences (subject, theme, seed, intensity, updated_epoch)
            VALUES ($subject, $theme, $seed, $intensity, $now)
            ON CONFLICT (subject) DO UPDATE SET
                theme = excluded.theme,
                seed = excluded.seed,
                intensity = excluded.intensity,
                updated_epoch = excluded.updated_epoch
            """;
        cmd.Parameters.AddWithValue("$subject", subject);
        cmd.Parameters.AddWithValue("$theme", appearance.Theme);
        cmd.Parameters.AddWithValue("$seed", (object?)appearance.Seed ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$intensity", (object?)appearance.Intensity ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$now", nowEpoch);
        cmd.ExecuteNonQuery();
    }

    private SqliteConnection Open()
    {
        var db = new SqliteConnection(_connectionString);
        db.Open();
        EnsureCreated(db);
        return db;
    }

    private void EnsureCreated(SqliteConnection db)
    {
        lock (_gate)
        {
            if (_created)
            {
                return;
            }
            using var cmd = db.CreateCommand();
            cmd.CommandText = """
                CREATE TABLE IF NOT EXISTS user_preferences (
                    subject       TEXT PRIMARY KEY,
                    theme         TEXT NOT NULL,
                    seed          TEXT,
                    intensity     REAL,
                    updated_epoch INTEGER NOT NULL
                )
                """;
            cmd.ExecuteNonQuery();
            _created = true;
        }
    }
}

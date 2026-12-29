namespace LifekitDashboard.Relay;

/// <summary>
/// Where the dashboard's own relay key lives. The directory is the read-only
/// mount of ${LIFEKIT_SECRETS_DIR}/dashboard-relay (id_ed25519 plus a pinned
/// known_hosts, optionally the same ssh_config shape as kit-relay/). With no
/// key the box reports "relay not configured" and the rest of the app runs.
/// </summary>
public sealed record RelaySettings(string Dir, string Host, string? User)
{
    public const string DefaultDir = "/run/lifekit/dashboard-relay";
    public const string DefaultHost = "host.docker.internal";

    public string KeyPath => Path.Combine(Dir, "id_ed25519");
    public string KnownHostsPath => Path.Combine(Dir, "known_hosts");
    public string ConfigPath => Path.Combine(Dir, "ssh_config");

    public bool Configured => File.Exists(KeyPath) && (File.Exists(ConfigPath) || (File.Exists(KnownHostsPath) && !string.IsNullOrWhiteSpace(User)));

    public static RelaySettings From(IConfiguration config) => new(
        config["RELAY_DIR"] is { Length: > 0 } dir ? dir : DefaultDir,
        config["RELAY_SSH_HOST"] is { Length: > 0 } host ? host : DefaultHost,
        config["RELAY_SSH_USER"]);
}

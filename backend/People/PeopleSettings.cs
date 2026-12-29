namespace LifekitDashboard.People;

/// <summary>
/// Where the People page's service is and the shared secret it expects. The dashboard holds no
/// Tailscale, Logto or SMTP secret: lifekit-stack's <c>people-serve</c> does, and this is the one
/// credential that reaches it (<c>PEOPLE_SERVE_SECRET</c>, lifekit-stack docs/runbook.md "People
/// serve"). With no secret, or a base URL that is not http(s), the page reports "not enabled" and
/// nothing is called.
/// </summary>
public sealed record PeopleSettings(Uri? BaseUrl, string? Secret)
{
    /// <summary>The service's address on the internal <c>lifekit-people</c> network.</summary>
    public const string DefaultBaseUrl = "http://people-serve:8095";

    public bool Enabled => BaseUrl is not null && !string.IsNullOrEmpty(Secret);

    public static PeopleSettings From(IConfiguration config)
    {
        var raw = config["PEOPLE_SERVE_URL"] is { Length: > 0 } url ? url : DefaultBaseUrl;
        var baseUrl = Uri.TryCreate(raw, UriKind.Absolute, out var parsed) && parsed.Scheme is "http" or "https"
            ? parsed
            : null;
        return new PeopleSettings(baseUrl, config["PEOPLE_SERVE_SECRET"] is { Length: > 0 } secret ? secret : null);
    }
}

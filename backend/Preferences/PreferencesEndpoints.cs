using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using LifekitDashboard.Relay;
using Microsoft.Data.Sqlite;

namespace LifekitDashboard.Preferences;

/// <summary>An appearance on the wire. <c>seed</c> and <c>intensity</c> are omitted, never
/// null, when unset: the shared client reads absence as "the app's default".</summary>
public sealed record AppearanceDto(
    string Theme,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Seed = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Intensity = null);

public sealed record PreferencesDto(AppearanceDto Appearance);

public sealed record AppearanceRequest(string? Theme, string? Seed = null, double? Intensity = null);

public sealed record PreferencesRequest(AppearanceRequest? Appearance);

/// <summary>
/// GET and PATCH /api/me/preferences, the account tier of the lifekit app-shell
/// standard (@lifekit-hq/core <c>accountPreferencesStore</c>): the signed-in user's own
/// appearance. The dashboard has no user store, so the identity is the oauth2-proxy email
/// the edge forwards, and only a request that came through the edge is served
/// (<see cref="EdgeGate"/>); anyone who could reach the container directly could otherwise
/// name any user. GET always returns every field (theme defaults to <c>system</c>). PATCH
/// takes any subset of the top-level fields: a present <c>appearance</c> replaces the stored
/// one wholesale (an omitted seed clears it), an absent one is untouched, and the full
/// object comes back.
/// </summary>
public static partial class PreferencesEndpoints
{
    private static readonly string[] Themes = ["system", "light", "dark"];

    [GeneratedRegex(@"^#[0-9a-fA-F]{6}\z")]
    private static partial Regex SeedPattern();

    public static void MapPreferences(this WebApplication app)
    {
        var me = app.MapGroup("/api/me").AddEndpointFilter<EdgeGate>();

        me.MapGet("/preferences", (PreferencesStore store, HttpContext ctx, ILogger<PreferencesStore> log) =>
            Guarded(log, () => Results.Json(Read(store, Subject(ctx)))));

        me.MapPatch("/preferences", (PreferencesRequest request, PreferencesStore store, TimeProvider time, HttpContext ctx, ILogger<PreferencesStore> log) =>
            Guarded(log, () =>
            {
                var subject = Subject(ctx);
                if (request.Appearance is { } appearance)
                {
                    var errors = Validate(appearance);
                    if (errors.Count > 0)
                    {
                        return Results.Json(
                            new { status = "invalid", problem = "invalid preferences", errors },
                            statusCode: 400);
                    }
                    store.Put(
                        subject,
                        new StoredAppearance(appearance.Theme!, appearance.Seed?.ToLowerInvariant(), appearance.Intensity),
                        time.GetUtcNow().ToUnixTimeSeconds());
                }
                return Results.Json(Read(store, subject));
            }));
    }

    // The EdgeGate has already required a non-empty identity.
    private static string Subject(HttpContext ctx) =>
        ctx.Request.Headers[EdgeGate.IdentityHeader].ToString().Trim().ToLowerInvariant();

    private static PreferencesDto Read(PreferencesStore store, string subject) =>
        store.Get(subject) is { } stored
            ? new PreferencesDto(new AppearanceDto(stored.Theme, stored.Seed, stored.Intensity))
            : new PreferencesDto(new AppearanceDto("system"));

    private static Dictionary<string, string> Validate(AppearanceRequest appearance)
    {
        var errors = new Dictionary<string, string>();
        if (appearance.Theme is null || !Themes.Contains(appearance.Theme))
        {
            errors["appearance.theme"] = "must be system, light or dark";
        }
        if (appearance.Seed is not null && !SeedPattern().IsMatch(appearance.Seed))
        {
            errors["appearance.seed"] = "must be a #rrggbb colour";
        }
        if (appearance.Intensity is { } intensity && !(intensity is >= 0 and <= 1))
        {
            errors["appearance.intensity"] = "must be between 0 and 1";
        }
        return errors;
    }

    // A volume that cannot be written (no mount in local dev) is "unavailable", not a crash;
    // the page keeps the appearance on the device.
    private static IResult Guarded(ILogger log, Func<IResult> work)
    {
        try
        {
            return work();
        }
        catch (Exception e) when (e is SqliteException or IOException or UnauthorizedAccessException)
        {
            log.LogWarning(e, "preferences store unavailable");
            return Results.Json(new { status = "unavailable", problem = "preferences store unavailable" }, statusCode: 503);
        }
    }
}

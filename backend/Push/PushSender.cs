using System.Net;
using System.Text.Json;
using Lib.Net.Http.WebPush;
using Lib.Net.Http.WebPush.Authentication;

namespace LifekitDashboard.Push;

public enum PushOutcome { Delivered, Gone, Failed }

/// <summary>Delivers one encrypted payload to one subscription.</summary>
public interface IPushTransport
{
    Task<PushOutcome> SendAsync(StoredSubscription sub, string payload, bool urgent, CancellationToken ct);
}

/// <summary>
/// Standard Web Push (RFC 8030 + VAPID RFC 8292) through Lib.Net.Http.WebPush,
/// which uses .NET's own crypto. The VAPID keys are validated when this is
/// built, so a malformed key fails the app's start instead of every push.
/// </summary>
public sealed class WebPushTransport : IPushTransport, IDisposable
{
    // A push nobody saw within a day is stale news.
    private const int TimeToLiveSeconds = 24 * 60 * 60;

    private readonly PushServiceClient _client;
    private readonly VapidAuthentication _vapid;
    private readonly ILogger<WebPushTransport> _log;

    public WebPushTransport(PushSettings settings, HttpClient http, ILogger<WebPushTransport> log)
    {
        _vapid = new VapidAuthentication(settings.PublicKey, settings.PrivateKey) { Subject = settings.Subject };
        // No in-call sleeping on 429: the next transition is the retry.
        _client = new PushServiceClient(http) { DefaultAuthentication = _vapid, AutoRetryAfter = false };
        _log = log;
    }

    public async Task<PushOutcome> SendAsync(StoredSubscription sub, string payload, bool urgent, CancellationToken ct)
    {
        var target = new PushSubscription { Endpoint = sub.Endpoint };
        target.SetKey(PushEncryptionKeyName.P256DH, sub.P256dh);
        target.SetKey(PushEncryptionKeyName.Auth, sub.Auth);
        var message = new PushMessage(payload)
        {
            TimeToLive = TimeToLiveSeconds,
            Urgency = urgent ? PushMessageUrgency.High : PushMessageUrgency.Normal,
        };

        try
        {
            await _client.RequestPushMessageDeliveryAsync(target, message, ct);
            return PushOutcome.Delivered;
        }
        catch (PushServiceClientException e) when (e.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone)
        {
            // The install is gone (reinstall, revoked permission).
            return PushOutcome.Gone;
        }
        catch (PushServiceClientException e)
        {
            // 400/401/403 is our VAPID config, not a dead endpoint: keep the row.
            _log.LogWarning("push to {Host} failed: {Status} {Body}", Host(sub), (int)e.StatusCode, e.Body);
            return PushOutcome.Failed;
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested))
        {
            // Unreachable push service or the HttpClient timeout.
            _log.LogWarning("push to {Host} failed: {Error}", Host(sub), e.Message);
            return PushOutcome.Failed;
        }
    }

    public void Dispose() => _vapid.Dispose();

    // The endpoint path is a capability; log only the push service's host.
    private static string Host(StoredSubscription sub) =>
        Uri.TryCreate(sub.Endpoint, UriKind.Absolute, out var uri) ? uri.Host : "?";
}

/// <summary>Fans a note out to every stored subscription at once (one slow
/// endpoint must not hold up the rest) and prunes the
/// ones the push service reports gone.</summary>
public sealed class PushDispatcher(SubscriptionStore store, IPushTransport transport, ILogger<PushDispatcher> log)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task SendAsync(PushNote note, CancellationToken ct)
    {
        var payload = JsonSerializer.Serialize(new { title = note.Title, body = note.Body, url = note.Url, tag = note.Tag }, Json);
        var subs = store.All();
        await Task.WhenAll(subs.Select(async sub =>
        {
            if (await transport.SendAsync(sub, payload, note.Urgent, ct) == PushOutcome.Gone)
            {
                store.Remove(sub.Endpoint);
                log.LogInformation("pruned a push subscription the push service reports gone");
            }
        }));
        log.LogInformation("push {Tag} sent to {Count} subscription(s)", note.Tag, subs.Count);
    }
}

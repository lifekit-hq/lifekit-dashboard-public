using System.Text;
using System.Text.Json.Nodes;

namespace LifekitDashboard.People;

/// <summary>What one call to the People service came to.</summary>
public sealed record PeopleReply(int Status, string Body);

/// <summary>Why a call did not reach an answer: the service is not there, or it did not answer in time.</summary>
public enum PeopleFailure
{
    Unreachable,
    TimedOut,
}

public sealed class PeopleUnavailableException(PeopleFailure failure, Exception inner)
    : Exception($"people service {failure}", inner)
{
    public PeopleFailure Failure { get; } = failure;
}

/// <summary>
/// The dashboard's one outbound path to <c>people-serve</c>. Every request carries the shared
/// secret and the signed-in owner's email as the edge forwarded it; the caller supplies nothing
/// else for the service to trust. Typed <see cref="HttpClient"/> (IHttpClientFactory), so the
/// handler is pooled and a test swaps it.
/// </summary>
public sealed class PeopleClient(HttpClient http, PeopleSettings settings)
{
    public const string SecretHeader = "X-People-Secret";
    public const string OwnerHeader = "X-Auth-Request-Email";

    // The service answers a list of people in a few KiB; anything near this is not the service.
    private const int MaxReplyBytes = 1 << 20;

    public async Task<PeopleReply> SendAsync(HttpMethod method, string path, string ownerEmail, JsonObject? body, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, path);
        request.Headers.Add(SecretHeader, settings.Secret);
        request.Headers.Add(OwnerHeader, ownerEmail);
        if (body is not null)
        {
            request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        }
        try
        {
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            return new PeopleReply((int)response.StatusCode, await ReadCappedAsync(response, ct));
        }
        catch (HttpRequestException ex)
        {
            throw new PeopleUnavailableException(PeopleFailure.Unreachable, ex);
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new PeopleUnavailableException(PeopleFailure.TimedOut, ex);
        }
    }

    private static async Task<string> ReadCappedAsync(HttpResponseMessage response, CancellationToken ct)
    {
        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using var buffer = new MemoryStream();
        var chunk = new byte[8192];
        int read;
        while ((read = await stream.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > MaxReplyBytes)
            {
                return string.Empty;
            }
            buffer.Write(chunk, 0, read);
        }
        return Encoding.UTF8.GetString(buffer.GetBuffer(), 0, (int)buffer.Length);
    }
}

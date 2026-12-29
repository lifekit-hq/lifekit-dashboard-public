using System.Diagnostics;
using System.Text.Json;
using LifekitDashboard.Observability;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace LifekitDashboard.Tests;

/// <summary>
/// The stdout log line is one JSON object with the W3C trace id at the top
/// level - the shape the platform contract checker's `logs` item reads.
/// </summary>
public class JsonConsoleFormatterTests
{
    private static readonly DateTimeOffset Now = new(2026, 9, 17, 12, 0, 0, TimeSpan.Zero);

    private static LogEntry<TState> Entry<TState>(TState state, LogLevel level = LogLevel.Information,
        Exception? exception = null, int eventId = 0) =>
        new(level, "Test.Category", new EventId(eventId), state, exception, (s, _) => s?.ToString() ?? "");

    private static JsonDocument Parse(string line)
    {
        Assert.DoesNotContain('\n', line.TrimEnd('\n'));
        return JsonDocument.Parse(line);
    }

    [Fact]
    public void WritesOneJsonObjectWithBasicFields()
    {
        var line = JsonConsoleFormatter.Format(Entry("hello"), "hello", activity: null, Now);

        using var doc = Parse(line);
        var root = doc.RootElement;
        Assert.Equal("2026-09-17T12:00:00.0000000+00:00", root.GetProperty("ts").GetString());
        Assert.Equal("Information", root.GetProperty("level").GetString());
        Assert.Equal("Test.Category", root.GetProperty("category").GetString());
        Assert.Equal("hello", root.GetProperty("message").GetString());
        Assert.False(root.TryGetProperty("trace_id", out _));
        Assert.False(root.TryGetProperty("exception", out _));
        Assert.False(root.TryGetProperty("event_id", out _));
    }

    [Fact]
    public void CarriesTheCurrentActivityTraceIdAtTopLevel()
    {
        using var activity = new Activity("request");
        activity.SetIdFormat(ActivityIdFormat.W3C);
        activity.SetParentId("00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01");
        activity.Start();

        var line = JsonConsoleFormatter.Format(Entry("in request"), "in request", activity, Now);

        using var doc = Parse(line);
        Assert.Equal("0af7651916cd43dd8448eb211c80319c", doc.RootElement.GetProperty("trace_id").GetString());
        Assert.Equal(activity.SpanId.ToHexString(), doc.RootElement.GetProperty("span_id").GetString());
    }

    [Fact]
    public void IncludesStructuredPropertiesAndExceptionWithoutBreakingTheLine()
    {
        var state = new List<KeyValuePair<string, object?>>
        {
            new("Path", "/readyz"),
            new("StatusCode", 503),
            new("{OriginalFormat}", "Request {Path} -> {StatusCode}"),
        };
        var ex = new InvalidOperationException("boom\nsecond line");

        var line = JsonConsoleFormatter.Format(Entry(state, LogLevel.Error, ex, eventId: 7), "Request /readyz -> 503", null, Now);

        using var doc = Parse(line);
        var root = doc.RootElement;
        Assert.Equal("Error", root.GetProperty("level").GetString());
        Assert.Equal(7, root.GetProperty("event_id").GetInt32());
        Assert.Equal("/readyz", root.GetProperty("props").GetProperty("Path").GetString());
        Assert.Equal("503", root.GetProperty("props").GetProperty("StatusCode").GetString());
        Assert.False(root.GetProperty("props").TryGetProperty("{OriginalFormat}", out _));
        Assert.Contains("boom", root.GetProperty("exception").GetString());
    }

    [Fact]
    public void FormatterIsRegisteredUnderItsName()
    {
        Assert.Equal("lifekit-json", JsonConsoleFormatter.FormatterName);
    }
}

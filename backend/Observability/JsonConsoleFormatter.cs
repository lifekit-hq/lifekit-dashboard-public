using System.Diagnostics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Logging.Console;
using Microsoft.Extensions.Options;

namespace LifekitDashboard.Observability;

/// <summary>
/// One JSON object per log line on stdout, with the W3C trace id at the top
/// level (<c>trace_id</c>) so the platform contract's log check
/// (lifekit-stack <c>scripts/platform-contract.py</c>) can see it. The built-in
/// <c>AddJsonConsole</c> formatter nests the trace id inside <c>Scopes</c>,
/// which that check does not look into.
/// </summary>
public sealed class JsonConsoleFormatter : ConsoleFormatter
{
    public const string FormatterName = "lifekit-json";

    // Log lines are read by machines and humans in `docker logs`, never
    // embedded in HTML: keep "+" and "&" literal instead of \u002B escapes.
    private static readonly JsonWriterOptions WriterOptions =
        new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private readonly TimeProvider _time;

    public JsonConsoleFormatter(IOptions<ConsoleFormatterOptions> options, TimeProvider time)
        : base(FormatterName)
    {
        _time = time;
    }

    public override void Write<TState>(
        in LogEntry<TState> logEntry,
        IExternalScopeProvider? scopeProvider,
        TextWriter textWriter)
    {
        var message = logEntry.Formatter(logEntry.State, logEntry.Exception);
        if (string.IsNullOrEmpty(message) && logEntry.Exception is null)
        {
            return;
        }

        textWriter.WriteLine(Format(logEntry, message, Activity.Current, _time.GetUtcNow()));
    }

    internal static string Format<TState>(
        in LogEntry<TState> entry,
        string message,
        Activity? activity,
        DateTimeOffset now)
    {
        var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer, WriterOptions))
        {
            w.WriteStartObject();
            w.WriteString("ts", now.ToString("O"));
            w.WriteString("level", entry.LogLevel.ToString());
            w.WriteString("category", entry.Category);
            w.WriteString("message", message);
            if (entry.EventId.Id != 0)
            {
                w.WriteNumber("event_id", entry.EventId.Id);
            }
            if (activity is not null && activity.IdFormat == ActivityIdFormat.W3C)
            {
                w.WriteString("trace_id", activity.TraceId.ToHexString());
                w.WriteString("span_id", activity.SpanId.ToHexString());
            }
            if (entry.State is IReadOnlyList<KeyValuePair<string, object?>> props)
            {
                WriteProps(w, props);
            }
            if (entry.Exception is not null)
            {
                w.WriteString("exception", entry.Exception.ToString());
            }
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(buffer.GetBuffer(), 0, (int)buffer.Length);
    }

    private static void WriteProps(Utf8JsonWriter w, IReadOnlyList<KeyValuePair<string, object?>> props)
    {
        var started = false;
        foreach (var (key, value) in props)
        {
            // The template itself is already rendered into "message".
            if (key == "{OriginalFormat}")
            {
                continue;
            }
            if (!started)
            {
                w.WriteStartObject("props");
                started = true;
            }
            w.WriteString(key, Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture));
        }
        if (started)
        {
            w.WriteEndObject();
        }
    }
}

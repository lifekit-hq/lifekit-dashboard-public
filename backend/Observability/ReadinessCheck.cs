using Microsoft.Extensions.FileProviders;

namespace LifekitDashboard.Observability;

/// <summary>
/// Readiness for the platform contract's <c>/readyz</c>: can this instance
/// serve its purpose right now? The app is a static links page, so that is
/// the compiled SPA being present in the web root, otherwise the page is a 404.
/// The linked surfaces (Control UI, Grafana, finance-sentry, ...) are
/// deliberately NOT part of readiness: one of them being down must not turn a
/// dashboard deploy red.
/// </summary>
public sealed class ReadinessCheck
{
    private readonly IFileProvider _webRoot;

    public ReadinessCheck(IWebHostEnvironment env)
    {
        _webRoot = env.WebRootFileProvider;
    }

    public ReadinessResult Evaluate()
    {
        var problems = new List<string>();
        if (!_webRoot.GetFileInfo("index.html").Exists)
        {
            problems.Add("SPA bundle missing (wwwroot/index.html)");
        }
        return new ReadinessResult(problems.Count == 0, problems);
    }
}

public sealed record ReadinessResult(bool Ready, IReadOnlyList<string> Problems);

using System.Diagnostics;
using System.Text;

namespace LifekitDashboard.Relay;

public sealed record RelayRunResult(int ExitCode, string Stdout, string Stderr);

/// <summary>Runs the ssh client against the host's kit-relay forced command. Faked in tests.</summary>
public interface IRelayRunner
{
    Task<RelayRunResult> RunAsync(IReadOnlyList<string> args, string stdin, CancellationToken ct);
}

/// <summary>
/// The real runner: <c>ssh</c> started directly with an argument list, so no
/// shell ever parses anything. The note body goes to stdin.
/// </summary>
public sealed class SshRelayRunner : IRelayRunner
{
    public async Task<RelayRunResult> RunAsync(IReadOnlyList<string> args, string stdin, CancellationToken ct)
    {
        var info = new ProcessStartInfo("ssh")
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardInputEncoding = new UTF8Encoding(false),
        };
        foreach (var arg in args) info.ArgumentList.Add(arg);

        using var process = new Process { StartInfo = info };
        try
        {
            process.Start();
        }
        catch (System.ComponentModel.Win32Exception ex)
        {
            return new RelayRunResult(127, "", $"ssh client not available: {ex.Message}");
        }

        var stdout = process.StandardOutput.ReadToEndAsync(ct);
        var stderr = process.StandardError.ReadToEndAsync(ct);
        try
        {
            await process.StandardInput.WriteAsync(stdin.AsMemory(), ct);
            process.StandardInput.Close();
            await process.WaitForExitAsync(ct);
        }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
            throw;
        }
        catch (IOException)
        {
            // ssh exited before reading the body (refused); its exit code says why.
            await process.WaitForExitAsync(ct);
        }
        return new RelayRunResult(process.ExitCode, await stdout, await stderr);
    }
}

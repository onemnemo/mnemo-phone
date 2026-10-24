using System.Collections.Concurrent;
using Microsoft.AspNetCore.Http.HttpResults;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Lifecycle;
using Xunit;

namespace Mnemo.Host.Tests.Lifecycle;

/// <summary>The choosers and launcher a shell without a desktop window supplies, such as Android.</summary>
public sealed class ExternalFileDialogsTests : IDisposable
{
    private readonly string _folder = Directory.CreateTempSubdirectory("mnemo-external-dialogs").FullName;

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    [Fact]
    public void A_sink_is_taken_once_by_its_full_path()
    {
        var path = Path.Combine(_folder, "deck.mnemo");
        var save = new ExternalSave(path, _ => Task.CompletedTask, "deck.mnemo");

        ExportSinks.Register(save);

        Assert.Null(ExportSinks.Take(Path.Combine(_folder, "other.mnemo")));
        Assert.Same(save, ExportSinks.Take(Path.Combine(_folder, ".", "deck.mnemo")));
        Assert.Null(ExportSinks.Take(path));
    }

    [Fact]
    public void A_discarded_export_abandons_its_sink()
    {
        var target = new ExportTarget(_folder, Path.Combine(_folder, "failed.mnemo"));
        var abandoned = 0;
        ExportSinks.Register(new ExternalSave(target.FullPath, _ => Task.CompletedTask, Abandon: () => abandoned++));
        var pending = ExportDestination.PathFor(target);
        File.WriteAllText(pending, "half an export");

        ExportDestination.Discard(pending);

        Assert.Equal(1, abandoned);
        Assert.False(File.Exists(pending));
        Assert.Null(ExportSinks.Take(target.FullPath));
    }

    [Fact]
    public void A_sink_whose_grant_lapsed_unclaimed_is_abandoned()
    {
        var lapsed = Path.Combine(_folder, "lapsed.mnemo");
        var claimed = Path.Combine(_folder, "claimed.mnemo");
        var abandoned = new List<string>();
        ExportSinks.Register(new ExternalSave(lapsed, _ => Task.CompletedTask, Abandon: () => abandoned.Add(lapsed)));
        ExportSinks.Register(new ExternalSave(claimed, _ => Task.CompletedTask, Abandon: () => abandoned.Add(claimed)));
        ExportSinks.MarkClaimed(claimed);

        ExportSinks.Sweep(DateTimeOffset.UtcNow + ExportGrants.DefaultLifetime + TimeSpan.FromSeconds(1));

        Assert.Equal([lapsed], abandoned);
        Assert.Null(ExportSinks.Take(lapsed));
        Assert.NotNull(ExportSinks.Take(claimed));
    }

    [Fact]
    public void Dialogs_are_available_once_an_external_chooser_is_supplied()
    {
        var dialogs = new NativeFileDialogs();
        Assert.False(dialogs.IsAvailable);

        dialogs.UseExternal(new FakeDialogs(_folder));

        Assert.True(dialogs.IsAvailable);
    }

    [Fact]
    public async Task A_chosen_save_registers_its_sink_and_returns_the_staging_path()
    {
        var fake = new FakeDialogs(_folder);
        var dialogs = new NativeFileDialogs();
        dialogs.UseExternal(fake);

        var path = await dialogs.PickSaveFileAsync("Save", startDirectory: null, "deck.mnemo");

        Assert.Equal(fake.Save!.StagingPath, path);
        Assert.Same(fake.Save, ExportSinks.Take(path!));
    }

    [Fact]
    public async Task A_dismissed_save_registers_nothing()
    {
        var dialogs = new NativeFileDialogs();
        dialogs.UseExternal(new FakeDialogs(_folder) { Dismiss = true });

        Assert.Null(await dialogs.PickSaveFileAsync("Save", startDirectory: null, "deck.mnemo"));
    }

    [Fact]
    public async Task An_open_hands_the_extensions_to_the_external_chooser()
    {
        var fake = new FakeDialogs(_folder);
        var dialogs = new NativeFileDialogs();
        dialogs.UseExternal(fake);

        var path = await dialogs.PickOpenFileAsync("Open", "mnemo-backup", ["mnemo-backup"]);

        Assert.Equal(Path.Combine(_folder, "picked"), path);
        Assert.Equal(["mnemo-backup"], fake.OpenExtensions!);
    }

    [Fact]
    public async Task A_commit_through_a_sink_reports_the_chosen_name_and_remembers_no_folder()
    {
        var staging = Path.Combine(_folder, "staging");
        Directory.CreateDirectory(staging);
        var target = new ExportTarget(staging, Path.Combine(staging, "deck.mnemo"));
        string? completed = null;
        ExportSinks.Register(new ExternalSave(target.FullPath, path =>
        {
            completed = File.ReadAllText(path);
            return Task.CompletedTask;
        }, "Deck (1).mnemo"));
        var pending = ExportDestination.PathFor(target);
        await File.WriteAllTextAsync(pending, "a whole export");
        var settings = new MemorySettings();

        var result = await ExportDestination.CommitAsync(target, pending, settings);

        Assert.Equal("a whole export", completed);
        Assert.Equal("Deck (1).mnemo", Assert.IsType<Ok<ExportSavedDto>>(result).Value!.Path);
        Assert.DoesNotContain(staging, await ExportFolders.ListAsync(settings));
    }

    [Fact]
    public void The_launcher_defers_to_an_external_one()
    {
        var launcher = new ShellLauncher();
        Assert.True(launcher.CanOpenFolders);

        var fake = new FakeLauncher();
        launcher.UseExternal(fake);
        var url = new Uri("https://example.com/page");

        Assert.False(launcher.CanOpenFolders);
        Assert.True(launcher.OpenUrl(url));
        Assert.Equal(url, fake.Opened);
    }

    private sealed class FakeDialogs(string folder) : IExternalFileDialogs
    {
        public bool Dismiss { get; init; }
        public ExternalSave? Save { get; private set; }
        public string[]? OpenExtensions { get; private set; }

        public Task<ExternalSave?> PickSaveAsync(string fileName)
        {
            Save = Dismiss ? null : new ExternalSave(Path.Combine(folder, Guid.NewGuid().ToString("N"), fileName), _ => Task.CompletedTask);
            return Task.FromResult(Save);
        }

        public Task<string?> PickOpenAsync(string[] extensions)
        {
            OpenExtensions = extensions;
            return Task.FromResult<string?>(Path.Combine(folder, "picked"));
        }
    }

    private sealed class FakeLauncher : IExternalLauncher
    {
        public Uri? Opened { get; private set; }
        public bool CanOpenFolders => false;

        public bool OpenUrl(Uri url)
        {
            Opened = url;
            return true;
        }
    }

    private sealed class MemorySettings : ISettingsService
    {
        private readonly ConcurrentDictionary<string, object?> _values = new(StringComparer.Ordinal);

        public Task<T> GetAsync<T>(string key, T defaultValue = default!) =>
            Task.FromResult(_values.TryGetValue(key, out var value) && value is T typed ? typed : defaultValue);

        public Task SetAsync<T>(string key, T value)
        {
            _values[key] = value;
            SettingChanged?.Invoke(this, key);
            return Task.CompletedTask;
        }

        public Task<bool> ExistsAsync(string key) => Task.FromResult(_values.ContainsKey(key));

        public event EventHandler<string>? SettingChanged;
    }
}

using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;

namespace NexMix.AudioBridge;

internal static class Program
{
    private const uint ProcessQueryLimitedInformation = 0x1000;

    private static readonly object WriteLock = new();
    private static readonly object DeviceLock = new();
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private static MMDeviceEnumerator? _enumerator;
    private static MMDevice? _device;
    private static NotificationClient? _notificationClient;

    private static bool _followDefault = true;
    private static string _requestedDeviceId = string.Empty;
    private static string _deviceId = string.Empty;
    private static string _deviceName = "Unknown Output";
    private static float _masterVolume = 1f;
    private static bool _masterMuted;

    private static readonly List<ActiveEndpointState> ActiveEndpoints = new();
    private static readonly List<SessionGroup> SessionGroups = new();
    private static readonly Dictionary<string, string?> IconCache = new(StringComparer.OrdinalIgnoreCase);
    private static string _lastSessionsSignature = string.Empty;
    private static long _lastSessionRefreshMs;
    private static long _lastVolumePollMs;
    private static long _lastVisualizerEmitMs;
    private static bool _visualizerWanted;
    private static VisualizerEngine? _visualizer;

    private static readonly CancellationTokenSource Cts = new();

    private sealed class ActiveEndpointState
    {
        public required string Id { get; init; }
        public required string Name { get; init; }
        public required bool IsDefault { get; init; }
        public required MMDevice Device { get; init; }
        public float MasterVolume { get; set; } = 1f;
        public bool MasterMuted { get; set; }
    }

    private sealed class SessionEntry
    {
        public required AudioSessionControl Control { get; init; }
        public required uint ProcessId { get; init; }
        public required string DeviceId { get; init; }
        public required string DeviceName { get; init; }
        public required bool IsDefaultDevice { get; init; }
    }

    private sealed class SessionGroup
    {
        public required string Id { get; init; }
        public required string Name { get; init; }
        public string? IconDataUrl { get; init; }
        public required bool IsSystem { get; init; }
        public bool IsActive { get; set; }
        public float Volume { get; set; } = 1f;
        public bool Muted { get; set; }
        public string OutputDeviceId { get; set; } = string.Empty;
        public string ActualDeviceId { get; set; } = string.Empty;
        public string ActualDeviceName { get; set; } = string.Empty;
        public float DeviceMasterVolume { get; set; } = 1f;
        public bool DeviceMasterMuted { get; set; }
        public HashSet<uint> ProcessIds { get; } = new();
        public List<SessionEntry> Sessions { get; } = new();
    }

    private static async Task<int> Main()
    {
        // Use UTF-8 without BOM so Unicode/Thai device and app names stay intact over pipes.
        var utf8NoBom = new UTF8Encoding(false);
        Console.InputEncoding = utf8NoBom;
        Console.OutputEncoding = utf8NoBom;

        try
        {
            _enumerator = new MMDeviceEnumerator();
            _visualizer = new VisualizerEngine(OnVisualizerStatus);
            _notificationClient = new NotificationClient(OnEndpointEvent);
            _enumerator.RegisterEndpointNotificationCallback(_notificationClient);

            BindDevice(preferredDeviceId: null, isInitialReady: true);
            EmitDeviceList();
            EmitSessions(forceRefresh: true, forceEmit: true);
        }
        catch (Exception ex)
        {
            WriteJson(new
            {
                type = "error",
                message = $"Failed to initialize Windows Core Audio: {ex.Message}"
            });
        }

        // Start 40 Hz real peak meter + session polling loop.
        var loopTask = Task.Run(() => MeterAndSyncLoopAsync(Cts.Token));

        // Read newline-delimited JSON commands from Electron via stdin.
        try
        {
            while (!Cts.IsCancellationRequested)
            {
                var line = await Console.In.ReadLineAsync();
                if (line is null)
                {
                    // Parent Electron process closed stdin — exit cleanly.
                    break;
                }

                var trimmed = line.Trim();
                if (trimmed.Length == 0) continue;

                HandleCommand(trimmed);
            }
        }
        catch (Exception ex)
        {
            WriteJson(new
            {
                type = "error",
                message = $"stdin loop error: {ex.Message}"
            });
        }
        finally
        {
            Cts.Cancel();
            try
            {
                await loopTask;
            }
            catch
            {
                // Ignore cancellation during shutdown.
            }

            Cleanup();
        }

        return 0;
    }

    private static void WriteJson(object payload)
    {
        try
        {
            var json = JsonSerializer.Serialize(payload, JsonOptions);
            lock (WriteLock)
            {
                Console.Out.WriteLine(json);
                Console.Out.Flush();
            }
        }
        catch
        {
            // Pipe may already be closed when Electron exits.
        }
    }

    private static void OnVisualizerStatus(bool active, string deviceName, string? error)
    {
        WriteJson(new
        {
            type = "visualizerStatus",
            active,
            deviceName,
            error
        });
    }

    private static void StartVisualizerForCurrentDevice()
    {
        MMDevice? deviceCopy;
        string deviceName;
        lock (DeviceLock)
        {
            _visualizerWanted = true;
            deviceCopy = _device;
            deviceName = _deviceName;
        }

        if (_visualizer is null) return;
        _visualizer.Start(deviceCopy, deviceName);
    }

    private static void StopVisualizer(bool clearWanted)
    {
        lock (DeviceLock)
        {
            if (clearWanted)
            {
                _visualizerWanted = false;
            }
        }

        _visualizer?.Stop();
    }

    private static void OnEndpointEvent(bool defaultChanged)
    {
        // Rebind on a background thread to avoid deadlocking the COM notification thread.
        _ = Task.Run(() =>
        {
            if (Cts.IsCancellationRequested) return;

            bool shouldRebind;
            string? targetId = null;

            lock (DeviceLock)
            {
                if (_followDefault && defaultChanged)
                {
                    shouldRebind = true;
                    targetId = null;
                }
                else if (!_followDefault && !string.IsNullOrEmpty(_requestedDeviceId))
                {
                    // Verify our manually selected device still exists and is active.
                    if (!IsEndpointActive(_requestedDeviceId))
                    {
                        _followDefault = true;
                        _requestedDeviceId = string.Empty;
                        shouldRebind = true;
                        targetId = null;
                    }
                    else
                    {
                        shouldRebind = false;
                    }
                }
                else
                {
                    shouldRebind = false;
                }
            }

            if (shouldRebind)
            {
                BindDevice(preferredDeviceId: targetId, isInitialReady: false);
            }

            EmitDeviceList();
            EmitSessions(forceRefresh: true, forceEmit: true);
        });
    }

    private static bool IsEndpointActive(string endpointId)
    {
        if (_enumerator is null || string.IsNullOrEmpty(endpointId)) return false;
        try
        {
            using var dev = _enumerator.GetDevice(endpointId);
            return dev.State == DeviceState.Active;
        }
        catch
        {
            return false;
        }
    }

    private static bool IsFxSoundApp(string name, string id)
    {
        return name.Contains("FxSound", StringComparison.OrdinalIgnoreCase)
            || id.Contains("fxsound", StringComparison.OrdinalIgnoreCase);
    }

    private static void BindDevice(string? preferredDeviceId, bool isInitialReady)
    {
        // Stop any active loopback capture before disposing the bound MMDevice.
        bool restartVisualizer;
        lock (DeviceLock)
        {
            restartVisualizer = _visualizerWanted;
        }
        if (restartVisualizer)
        {
            _visualizer?.Stop();
        }

        MMDevice? newlyBoundDevice = null;
        string newlyBoundName = string.Empty;

        lock (DeviceLock)
        {
            DisposeSessionGroupsLocked();
            DetachCurrentDeviceLocked();

            if (_enumerator is null) return;

            try
            {
                MMDevice nextDevice;
                if (!string.IsNullOrEmpty(preferredDeviceId))
                {
                    try
                    {
                        nextDevice = _enumerator.GetDevice(preferredDeviceId);
                        if (nextDevice.State != DeviceState.Active)
                        {
                            nextDevice.Dispose();
                            _followDefault = true;
                            _requestedDeviceId = string.Empty;
                            nextDevice = _enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
                        }
                        else
                        {
                            _followDefault = false;
                            _requestedDeviceId = preferredDeviceId;
                        }
                    }
                    catch
                    {
                        _followDefault = true;
                        _requestedDeviceId = string.Empty;
                        nextDevice = _enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
                    }
                }
                else
                {
                    _followDefault = true;
                    _requestedDeviceId = string.Empty;
                    nextDevice = _enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
                }

                _device = nextDevice;
                _deviceId = nextDevice.ID ?? string.Empty;
                _deviceName = nextDevice.FriendlyName ?? "Default Output";
                newlyBoundDevice = nextDevice;
                newlyBoundName = _deviceName;

                // Read current Windows values first — never overwrite volume on startup.
                _masterVolume = Clamp01(nextDevice.AudioEndpointVolume.MasterVolumeLevelScalar);
                _masterMuted = nextDevice.AudioEndpointVolume.Mute;

                nextDevice.AudioEndpointVolume.OnVolumeNotification += OnVolumeNotification;

                WriteJson(new
                {
                    type = isInitialReady ? "ready" : "master",
                    deviceId = _deviceId,
                    deviceName = _deviceName,
                    followDefault = _followDefault,
                    volume = _masterVolume,
                    muted = _masterMuted
                });
            }
            catch (Exception ex)
            {
                WriteJson(new
                {
                    type = "error",
                    message = $"No active output device available: {ex.Message}"
                });
            }
        }

        if (restartVisualizer && newlyBoundDevice is not null)
        {
            _visualizer?.Start(newlyBoundDevice, newlyBoundName);
        }
        else if (restartVisualizer)
        {
            OnVisualizerStatus(false, string.Empty, "ไม่พบอุปกรณ์เสียงขาออกที่ใช้งานได้");
        }
    }

    private static void DetachCurrentDeviceLocked()
    {
        if (_device is null) return;

        try
        {
            _device.AudioEndpointVolume.OnVolumeNotification -= OnVolumeNotification;
        }
        catch
        {
            // Device may already be disconnected.
        }

        try
        {
            _device.Dispose();
        }
        catch
        {
            // Ignore COM disposal errors on unplugged devices.
        }

        _device = null;
    }

    private static void DisposeActiveEndpointsLocked()
    {
        foreach (var ep in ActiveEndpoints)
        {
            try
            {
                ep.Device.Dispose();
            }
            catch
            {
                // Ignore COM disposal errors.
            }
        }
        ActiveEndpoints.Clear();
    }

    private static void DisposeSessionGroupsLocked()
    {
        foreach (var group in SessionGroups)
        {
            foreach (var entry in group.Sessions)
            {
                try
                {
                    entry.Control.Dispose();
                }
                catch
                {
                    // Ignore COM disposal errors.
                }
            }
        }
        SessionGroups.Clear();
        _lastSessionsSignature = string.Empty;
    }

    private static void RefreshActiveEndpointsLocked()
    {
        DisposeActiveEndpointsLocked();
        if (_enumerator is null) return;

        string defaultId = string.Empty;
        try
        {
            using var def = _enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
            defaultId = def.ID ?? string.Empty;
        }
        catch
        {
            // Ignore when no default device exists.
        }

        try
        {
            var collection = _enumerator.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active);
            for (int i = 0; i < collection.Count; i++)
            {
                MMDevice? dev = null;
                try
                {
                    dev = collection[i];
                    var id = dev.ID ?? string.Empty;
                    if (string.IsNullOrEmpty(id))
                    {
                        dev.Dispose();
                        continue;
                    }

                    var name = dev.FriendlyName ?? "Playback Device";
                    float vol = 1f;
                    bool muted = false;
                    try
                    {
                        vol = Clamp01(dev.AudioEndpointVolume.MasterVolumeLevelScalar);
                        muted = dev.AudioEndpointVolume.Mute;
                    }
                    catch
                    {
                        // Leave default fallback values if endpoint volume cannot be read.
                    }

                    ActiveEndpoints.Add(new ActiveEndpointState
                    {
                        Id = id,
                        Name = name,
                        IsDefault = string.Equals(id, defaultId, StringComparison.OrdinalIgnoreCase),
                        Device = dev,
                        MasterVolume = vol,
                        MasterMuted = muted
                    });
                }
                catch
                {
                    try
                    {
                        dev?.Dispose();
                    }
                    catch
                    {
                        // Ignore COM errors.
                    }
                }
            }
        }
        catch (Exception ex)
        {
            WriteJson(new
            {
                type = "error",
                message = $"Failed to enumerate active playback endpoints: {ex.Message}"
            });
        }
    }

    private static void RefreshEndpointMasterValuesLocked()
    {
        foreach (var ep in ActiveEndpoints)
        {
            try
            {
                ep.MasterVolume = Clamp01(ep.Device.AudioEndpointVolume.MasterVolumeLevelScalar);
                ep.MasterMuted = ep.Device.AudioEndpointVolume.Mute;
            }
            catch
            {
                // Ignore transient COM error during device switch/unplug.
            }
        }

        if (_device is not null)
        {
            try
            {
                _masterVolume = Clamp01(_device.AudioEndpointVolume.MasterVolumeLevelScalar);
                _masterMuted = _device.AudioEndpointVolume.Mute;
            }
            catch
            {
                // Ignore transient COM error.
            }
        }
    }

    private static void EmitDeviceList()
    {
        lock (DeviceLock)
        {
            if (_enumerator is null) return;

            try
            {
                string defaultId = string.Empty;
                try
                {
                    using var def = _enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
                    defaultId = def.ID ?? string.Empty;
                }
                catch
                {
                    // Ignore when no default device exists.
                }

                var list = new List<object>();
                var collection = _enumerator.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active);
                for (int i = 0; i < collection.Count; i++)
                {
                    var dev = collection[i];
                    try
                    {
                        var id = dev.ID ?? string.Empty;
                        var name = dev.FriendlyName ?? "Playback Device";
                        list.Add(new
                        {
                            id,
                            name,
                            isDefault = string.Equals(id, defaultId, StringComparison.OrdinalIgnoreCase)
                        });
                    }
                    finally
                    {
                        dev.Dispose();
                    }
                }

                WriteJson(new
                {
                    type = "devices",
                    devices = list,
                    selectedDeviceId = _deviceId,
                    followDefault = _followDefault
                });
            }
            catch (Exception ex)
            {
                WriteJson(new
                {
                    type = "error",
                    message = $"Failed to enumerate playback devices: {ex.Message}"
                });
            }
        }
    }

    private static void OnVolumeNotification(AudioVolumeNotificationData data)
    {
        try
        {
            _masterVolume = Clamp01(data.MasterVolume);
            _masterMuted = data.Muted;

            WriteJson(new
            {
                type = "master",
                deviceId = _deviceId,
                deviceName = _deviceName,
                followDefault = _followDefault,
                volume = _masterVolume,
                muted = _masterMuted
            });
        }
        catch
        {
            // Ignore transient notification errors.
        }
    }

    private static void RefreshSessionGroupsLocked()
    {
        DisposeSessionGroupsLocked();
        RefreshActiveEndpointsLocked();

        if (ActiveEndpoints.Count == 0) return;

        var byKey = new Dictionary<string, SessionGroup>(StringComparer.OrdinalIgnoreCase);
        var systemTargetEndpoint = ActiveEndpoints.FirstOrDefault(e =>
                string.Equals(e.Id, _deviceId, StringComparison.OrdinalIgnoreCase))
            ?? ActiveEndpoints.FirstOrDefault(e => e.IsDefault)
            ?? ActiveEndpoints[0];

        foreach (var ep in ActiveEndpoints)
        {
            try
            {
                var manager = ep.Device.AudioSessionManager;
                manager.RefreshSessions();
                var sessions = manager.Sessions;

                for (int i = 0; i < sessions.Count; i++)
                {
                    AudioSessionControl? ctrl = null;
                    try
                    {
                        ctrl = sessions[i];
                        var state = ctrl.State;
                        if (state == AudioSessionState.AudioSessionStateExpired)
                        {
                            ctrl.Dispose();
                            continue;
                        }

                        var isSystem = ctrl.IsSystemSoundsSession;
                        uint pid = 0;
                        try
                        {
                            pid = ctrl.GetProcessID;
                        }
                        catch
                        {
                            pid = 0;
                        }

                        if (isSystem || pid == 0)
                        {
                            // Keep a single System Sounds channel bound to the selected Master device
                            if (!string.Equals(ep.Id, systemTargetEndpoint.Id, StringComparison.OrdinalIgnoreCase))
                            {
                                ctrl.Dispose();
                                continue;
                            }
                            isSystem = true;
                        }

                        string? exePath = null;
                        string? processName = null;

                        if (!isSystem && pid > 0)
                        {
                            exePath = TryGetProcessImagePath((int)pid);
                            if (!string.IsNullOrEmpty(exePath))
                            {
                                processName = Path.GetFileNameWithoutExtension(exePath);
                            }
                            else
                            {
                                try
                                {
                                    using var proc = Process.GetProcessById((int)pid);
                                    processName = proc.ProcessName;
                                }
                                catch
                                {
                                    processName = null;
                                }
                            }
                        }

                        string displayName;
                        try
                        {
                            displayName = ctrl.DisplayName ?? string.Empty;
                        }
                        catch
                        {
                            displayName = string.Empty;
                        }

                        string name;
                        string groupKey;
                        if (isSystem)
                        {
                            name = "System Sounds";
                            groupKey = "__system_sounds__";
                        }
                        else
                        {
                            name = ResolveFriendlyAppName(displayName, processName, pid);
                            groupKey = !string.IsNullOrEmpty(exePath)
                                ? $"exe:{exePath.ToLowerInvariant()}"
                                : !string.IsNullOrEmpty(processName)
                                    ? $"proc:{processName.ToLowerInvariant()}"
                                    : $"pid:{pid}";
                        }

                        if (!byKey.TryGetValue(groupKey, out var group))
                        {
                            string? iconDataUrl = null;
                            if (!isSystem && !string.IsNullOrEmpty(exePath))
                            {
                                iconDataUrl = GetOrExtractIconDataUrl(exePath);
                            }

                            group = new SessionGroup
                            {
                                Id = groupKey,
                                Name = name,
                                IconDataUrl = iconDataUrl,
                                IsSystem = isSystem
                            };
                            byKey[groupKey] = group;
                        }

                        if (!isSystem && pid > 0)
                        {
                            group.ProcessIds.Add(pid);
                        }

                        group.Sessions.Add(new SessionEntry
                        {
                            Control = ctrl,
                            ProcessId = pid,
                            DeviceId = ep.Id,
                            DeviceName = ep.Name,
                            IsDefaultDevice = ep.IsDefault
                        });
                    }
                    catch
                    {
                        try
                        {
                            ctrl?.Dispose();
                        }
                        catch
                        {
                            // Ignore COM errors.
                        }
                    }
                }
            }
            catch
            {
                // Skip endpoint if its audio session manager is temporarily unavailable.
            }
        }

        foreach (var group in byKey.Values)
        {
            if (!group.IsSystem && !IsFxSoundApp(group.Name, group.Id))
            {
                group.OutputDeviceId = AudioPolicyConfig.GetPersistedEndpointForGroup(group.ProcessIds);
            }
            else
            {
                group.OutputDeviceId = string.Empty;
            }

            UpdateGroupStateFromWindowsLocked(group);
            SessionGroups.Add(group);
        }

        SessionGroups.Sort((a, b) =>
        {
            if (a.IsSystem != b.IsSystem) return a.IsSystem ? 1 : -1;
            return string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
        });
    }

    private static string SelectPrimaryDeviceIdLocked(SessionGroup group)
    {
        if (group.Sessions.Count == 0) return _deviceId;

        var defaultEpId = ActiveEndpoints.FirstOrDefault(e => e.IsDefault)?.Id ?? _deviceId;
        var preferredId = !string.IsNullOrEmpty(group.OutputDeviceId) ? group.OutputDeviceId : defaultEpId;

        // Collect per-device session activity states
        var activeDeviceIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var presentDeviceIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var entry in group.Sessions)
        {
            presentDeviceIds.Add(entry.DeviceId);
            try
            {
                if (entry.Control.State == AudioSessionState.AudioSessionStateActive)
                {
                    activeDeviceIds.Add(entry.DeviceId);
                }
            }
            catch
            {
                // Ignore expired session.
            }
        }

        // 1. Active session on the persisted/default target device
        if (!string.IsNullOrEmpty(preferredId) && activeDeviceIds.Contains(preferredId))
        {
            return preferredId;
        }

        // 2. Any active session on another device (prefer currently selected Master device on ties)
        if (activeDeviceIds.Count > 0)
        {
            if (activeDeviceIds.Contains(_deviceId)) return _deviceId;
            if (activeDeviceIds.Contains(defaultEpId)) return defaultEpId;
            return activeDeviceIds.First();
        }

        // 3. Inactive session on the persisted target device
        if (!string.IsNullOrEmpty(group.OutputDeviceId) && presentDeviceIds.Contains(group.OutputDeviceId))
        {
            return group.OutputDeviceId;
        }

        // 4. Inactive session on default device or currently selected Master device
        if (!string.IsNullOrEmpty(defaultEpId) && presentDeviceIds.Contains(defaultEpId))
        {
            return defaultEpId;
        }
        if (!string.IsNullOrEmpty(_deviceId) && presentDeviceIds.Contains(_deviceId))
        {
            return _deviceId;
        }

        // 5. Fallback to first available session device
        return group.Sessions[0].DeviceId;
    }

    private static void UpdateGroupStateFromWindowsLocked(SessionGroup group)
    {
        var primaryDeviceId = SelectPrimaryDeviceIdLocked(group);
        var endpoint = ActiveEndpoints.FirstOrDefault(e =>
            string.Equals(e.Id, primaryDeviceId, StringComparison.OrdinalIgnoreCase));

        group.ActualDeviceId = endpoint?.Id ?? primaryDeviceId;
        group.ActualDeviceName = endpoint?.Name
            ?? group.Sessions.FirstOrDefault(s =>
                string.Equals(s.DeviceId, primaryDeviceId, StringComparison.OrdinalIgnoreCase))?.DeviceName
            ?? _deviceName;
        group.DeviceMasterVolume = endpoint?.MasterVolume ?? _masterVolume;
        group.DeviceMasterMuted = endpoint?.MasterMuted ?? _masterMuted;

        bool anyActive = false;
        float volume = group.Volume;
        bool hasVol = false;
        bool allMuted = true;
        int validCount = 0;

        // Read state strictly from the primary device so stale sessions on old devices do not interfere
        foreach (var entry in group.Sessions)
        {
            if (!string.Equals(entry.DeviceId, primaryDeviceId, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            try
            {
                var st = entry.Control.State;
                if (st == AudioSessionState.AudioSessionStateExpired) continue;
                if (st == AudioSessionState.AudioSessionStateActive) anyActive = true;

                var sav = entry.Control.SimpleAudioVolume;
                var v = Clamp01(sav.Volume);
                var m = sav.Mute;

                if (!hasVol)
                {
                    volume = v;
                    hasVol = true;
                }
                else if (st == AudioSessionState.AudioSessionStateActive && v > volume)
                {
                    volume = v;
                }

                if (!m) allMuted = false;
                validCount++;
            }
            catch
            {
                // Ignore transient COM errors.
            }
        }

        if (validCount > 0)
        {
            group.IsActive = anyActive;
            group.Volume = volume;
            group.Muted = allMuted;
        }
    }

    private static void EmitSessions(bool forceRefresh, bool forceEmit)
    {
        lock (DeviceLock)
        {
            if (forceRefresh)
            {
                RefreshSessionGroupsLocked();
            }
            else
            {
                RefreshEndpointMasterValuesLocked();
                foreach (var g in SessionGroups)
                {
                    UpdateGroupStateFromWindowsLocked(g);
                }
            }

            var sb = new StringBuilder();
            var payload = new List<object>(SessionGroups.Count);

            foreach (var g in SessionGroups)
            {
                var volRounded = Math.Round(g.Volume, 3);
                var masterVolRounded = Math.Round(g.DeviceMasterVolume, 3);
                var canSwitchOutput = !g.IsSystem && !IsFxSoundApp(g.Name, g.Id);

                sb.Append(g.Id).Append('|')
                  .Append(g.Name).Append('|')
                  .Append(g.IsActive ? '1' : '0').Append('|')
                  .Append(volRounded).Append('|')
                  .Append(g.Muted ? '1' : '0').Append('|')
                  .Append(g.OutputDeviceId).Append('|')
                  .Append(g.ActualDeviceId).Append('|')
                  .Append(masterVolRounded).Append('|')
                  .Append(g.DeviceMasterMuted ? '1' : '0').Append(';');

                payload.Add(new
                {
                    id = g.Id,
                    name = g.Name,
                    icon = g.IconDataUrl,
                    isSystem = g.IsSystem,
                    isActive = g.IsActive,
                    volume = g.Volume,
                    muted = g.Muted,
                    outputDeviceId = g.OutputDeviceId,
                    actualDeviceId = g.ActualDeviceId,
                    actualDeviceName = g.ActualDeviceName,
                    deviceMasterVolume = g.DeviceMasterVolume,
                    deviceMasterMuted = g.DeviceMasterMuted,
                    canSwitchOutput
                });
            }

            var sig = sb.ToString();
            if (forceEmit || !string.Equals(sig, _lastSessionsSignature, StringComparison.Ordinal))
            {
                _lastSessionsSignature = sig;
                WriteJson(new
                {
                    type = "sessions",
                    sessions = payload
                });
            }
        }
    }

    private static string ResolveFriendlyAppName(string displayName, string? processName, uint pid)
    {
        if (!string.IsNullOrWhiteSpace(displayName) && !displayName.StartsWith('@'))
        {
            return displayName.Trim();
        }

        if (!string.IsNullOrWhiteSpace(processName))
        {
            var cleaned = processName.Trim();
            if (cleaned.Length > 0)
            {
                return char.ToUpperInvariant(cleaned[0]) + cleaned[1..];
            }
        }

        return $"App #{pid}";
    }

    private static string? TryGetProcessImagePath(int processId)
    {
        IntPtr handle = IntPtr.Zero;
        try
        {
            handle = OpenProcess(ProcessQueryLimitedInformation, false, processId);
            if (handle == IntPtr.Zero) return null;

            var sb = new StringBuilder(1024);
            uint size = (uint)sb.Capacity;
            if (QueryFullProcessImageName(handle, 0, sb, ref size) && size > 0)
            {
                return sb.ToString();
            }
        }
        catch
        {
            // Protected process or exited process.
        }
        finally
        {
            if (handle != IntPtr.Zero)
            {
                CloseHandle(handle);
            }
        }

        return null;
    }

    private static string? GetOrExtractIconDataUrl(string exePath)
    {
        if (IconCache.TryGetValue(exePath, out var cached))
        {
            return cached;
        }

        string? result = null;
        try
        {
            if (File.Exists(exePath))
            {
                using var icon = Icon.ExtractAssociatedIcon(exePath);
                if (icon is not null)
                {
                    using var rawBmp = icon.ToBitmap();
                    using var resized = new Bitmap(rawBmp, new Size(32, 32));
                    using var ms = new MemoryStream();
                    resized.Save(ms, ImageFormat.Png);
                    result = $"data:image/png;base64,{Convert.ToBase64String(ms.ToArray())}";
                }
            }
        }
        catch
        {
            result = null;
        }

        IconCache[exePath] = result;
        return result;
    }

    private static void HandleSetAppOutputDevice(string id, string targetDeviceId, string reqId)
    {
        List<uint> pids;
        string appName;
        bool isSystem;
        bool isFxSound;

        lock (DeviceLock)
        {
            var group = SessionGroups.FirstOrDefault(g =>
                string.Equals(g.Id, id, StringComparison.OrdinalIgnoreCase));
            if (group is null)
            {
                WriteJson(new
                {
                    type = "commandResult",
                    reqId,
                    ok = false,
                    error = "ไม่พบช่องเสียงของโปรแกรมที่เลือก กรุณากดรีเฟรชแล้วลองใหม่",
                    id,
                    deviceId = targetDeviceId
                });
                return;
            }

            appName = group.Name;
            isSystem = group.IsSystem;
            isFxSound = IsFxSoundApp(group.Name, group.Id);
            pids = group.ProcessIds.ToList();
        }

        if (isSystem || isFxSound)
        {
            WriteJson(new
            {
                type = "commandResult",
                reqId,
                ok = false,
                error = $"ไม่รองรับการเปลี่ยนอุปกรณ์เสียงออกสำหรับ {appName}",
                id,
                deviceId = targetDeviceId
            });
            return;
        }

        var cleanedTarget = targetDeviceId.Trim();
        if (cleanedTarget.Length > 0 && !IsEndpointActive(cleanedTarget))
        {
            WriteJson(new
            {
                type = "commandResult",
                reqId,
                ok = false,
                error = "อุปกรณ์เสียงออกที่เลือกไม่ได้เปิดใช้งานอยู่",
                id,
                deviceId = cleanedTarget
            });
            EmitSessions(forceRefresh: true, forceEmit: true);
            return;
        }

        bool ok = AudioPolicyConfig.SetAppOutputDevice(pids, cleanedTarget, out string? errorMessage);
        WriteJson(new
        {
            type = "commandResult",
            reqId,
            ok,
            error = ok ? null : (errorMessage ?? "สลับอุปกรณ์เสียงออกไม่สำเร็จ"),
            id,
            deviceId = cleanedTarget
        });

        // Always refresh from Windows so UI shows the real confirmed state
        EmitSessions(forceRefresh: true, forceEmit: true);
    }

    private static void HandleClearAllAppOutputDevices(string reqId)
    {
        bool ok = AudioPolicyConfig.ClearAll(out string? errorMessage);
        WriteJson(new
        {
            type = "commandResult",
            reqId,
            ok,
            error = ok ? null : (errorMessage ?? "คืนค่าอุปกรณ์เสียงเริ่มต้นไม่สำเร็จ")
        });

        EmitSessions(forceRefresh: true, forceEmit: true);
    }

    private static void HandleCommand(string jsonLine)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonLine);
            var root = doc.RootElement;
            if (!root.TryGetProperty("cmd", out var cmdProp)) return;
            var cmd = cmdProp.GetString();

            switch (cmd)
            {
                case "ping":
                    WriteJson(new { type = "pong" });
                    break;

                case "getMaster":
                    EmitCurrentMaster();
                    break;

                case "getDevices":
                    EmitDeviceList();
                    break;

                case "setDevice":
                {
                    string? requested = null;
                    if (root.TryGetProperty("deviceId", out var devProp) && devProp.ValueKind == JsonValueKind.String)
                    {
                        var val = devProp.GetString();
                        requested = string.IsNullOrWhiteSpace(val) ? null : val;
                    }
                    BindDevice(preferredDeviceId: requested, isInitialReady: false);
                    EmitDeviceList();
                    EmitSessions(forceRefresh: true, forceEmit: true);
                    break;
                }

                case "getSessions":
                    EmitSessions(forceRefresh: true, forceEmit: true);
                    break;

                case "setMasterVolume":
                    if (root.TryGetProperty("volume", out var volProp) && volProp.TryGetDouble(out var vol))
                    {
                        SetMasterVolume((float)Clamp01(vol));
                    }
                    break;

                case "setMasterMute":
                    if (root.TryGetProperty("muted", out var muteProp) &&
                        (muteProp.ValueKind == JsonValueKind.True || muteProp.ValueKind == JsonValueKind.False))
                    {
                        SetMasterMute(muteProp.GetBoolean());
                    }
                    break;

                case "setAppVolume":
                    if (root.TryGetProperty("id", out var appIdProp) &&
                        appIdProp.ValueKind == JsonValueKind.String &&
                        root.TryGetProperty("volume", out var appVolProp) &&
                        appVolProp.TryGetDouble(out var appVol))
                    {
                        SetAppVolume(appIdProp.GetString()!, (float)Clamp01(appVol));
                    }
                    break;

                case "setAppMute":
                    if (root.TryGetProperty("id", out var mIdProp) &&
                        mIdProp.ValueKind == JsonValueKind.String &&
                        root.TryGetProperty("muted", out var mValProp) &&
                        (mValProp.ValueKind == JsonValueKind.True || mValProp.ValueKind == JsonValueKind.False))
                    {
                        SetAppMute(mIdProp.GetString()!, mValProp.GetBoolean());
                    }
                    break;

                case "setAppOutputDevice":
                {
                    var reqId = root.TryGetProperty("reqId", out var rProp) && rProp.ValueKind == JsonValueKind.String
                        ? rProp.GetString() ?? string.Empty
                        : string.Empty;
                    var appId = root.TryGetProperty("id", out var idProp) && idProp.ValueKind == JsonValueKind.String
                        ? idProp.GetString() ?? string.Empty
                        : string.Empty;
                    var targetDevId = root.TryGetProperty("deviceId", out var dProp) && dProp.ValueKind == JsonValueKind.String
                        ? dProp.GetString() ?? string.Empty
                        : string.Empty;

                    HandleSetAppOutputDevice(appId, targetDevId, reqId);
                    break;
                }

                case "clearAllAppOutputDevices":
                {
                    var reqId = root.TryGetProperty("reqId", out var rProp) && rProp.ValueKind == JsonValueKind.String
                        ? rProp.GetString() ?? string.Empty
                        : string.Empty;
                    HandleClearAllAppOutputDevices(reqId);
                    break;
                }

                case "startVisualizer":
                    _ = Task.Run(StartVisualizerForCurrentDevice);
                    break;

                case "stopVisualizer":
                    StopVisualizer(clearWanted: true);
                    break;

                case "shutdown":
                    StopVisualizer(clearWanted: true);
                    Cts.Cancel();
                    break;
            }
        }
        catch (Exception ex)
        {
            WriteJson(new
            {
                type = "error",
                message = $"Command error: {ex.Message}"
            });
        }
    }

    private static void EmitCurrentMaster()
    {
        lock (DeviceLock)
        {
            if (_device is null)
            {
                BindDevice(preferredDeviceId: _followDefault ? null : _requestedDeviceId, isInitialReady: false);
                return;
            }

            try
            {
                _masterVolume = Clamp01(_device.AudioEndpointVolume.MasterVolumeLevelScalar);
                _masterMuted = _device.AudioEndpointVolume.Mute;

                WriteJson(new
                {
                    type = "master",
                    deviceId = _deviceId,
                    deviceName = _deviceName,
                    followDefault = _followDefault,
                    volume = _masterVolume,
                    muted = _masterMuted
                });
            }
            catch (Exception ex)
            {
                WriteJson(new
                {
                    type = "error",
                    message = $"Failed to read master volume: {ex.Message}"
                });
            }
        }
    }

    private static void SetMasterVolume(float volume)
    {
        lock (DeviceLock)
        {
            if (_device is null) return;
            try
            {
                var clamped = Clamp01(volume);
                _device.AudioEndpointVolume.MasterVolumeLevelScalar = clamped;
                _masterVolume = clamped;
            }
            catch (Exception ex)
            {
                WriteJson(new
                {
                    type = "error",
                    message = $"Failed to set master volume: {ex.Message}"
                });
            }
        }
    }

    private static void SetMasterMute(bool muted)
    {
        lock (DeviceLock)
        {
            if (_device is null) return;
            try
            {
                _device.AudioEndpointVolume.Mute = muted;
                _masterMuted = muted;
            }
            catch (Exception ex)
            {
                WriteJson(new
                {
                    type = "error",
                    message = $"Failed to set master mute: {ex.Message}"
                });
            }
        }
    }

    private static void SetAppVolume(string id, float volume)
    {
        bool changed = false;
        lock (DeviceLock)
        {
            var group = SessionGroups.FirstOrDefault(g => string.Equals(g.Id, id, StringComparison.OrdinalIgnoreCase));
            if (group is null) return;

            var clamped = Clamp01(volume);
            foreach (var entry in group.Sessions)
            {
                try
                {
                    entry.Control.SimpleAudioVolume.Volume = clamped;
                    changed = true;
                }
                catch
                {
                    // Ignore expired session.
                }
            }

            if (changed)
            {
                group.Volume = clamped;
            }
        }

        if (changed)
        {
            EmitSessions(forceRefresh: false, forceEmit: true);
        }
    }

    private static void SetAppMute(string id, bool muted)
    {
        bool changed = false;
        lock (DeviceLock)
        {
            var group = SessionGroups.FirstOrDefault(g => string.Equals(g.Id, id, StringComparison.OrdinalIgnoreCase));
            if (group is null) return;

            foreach (var entry in group.Sessions)
            {
                try
                {
                    entry.Control.SimpleAudioVolume.Mute = muted;
                    changed = true;
                }
                catch
                {
                    // Ignore expired session.
                }
            }

            if (changed)
            {
                group.Muted = muted;
            }
        }

        if (changed)
        {
            EmitSessions(forceRefresh: false, forceEmit: true);
        }
    }

    private static async Task MeterAndSyncLoopAsync(CancellationToken token)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(25));
        _lastSessionRefreshMs = Environment.TickCount64;
        _lastVolumePollMs = Environment.TickCount64;

        while (await timer.WaitForNextTickAsync(token))
        {
            var nowMs = Environment.TickCount64;

            // Periodically discover newly started / closed audio apps & routing updates (~1.5s)
            if (nowMs - _lastSessionRefreshMs >= 1500)
            {
                _lastSessionRefreshMs = nowMs;
                EmitSessions(forceRefresh: true, forceEmit: false);
            }
            // Poll per-app volume/mute & per-endpoint Master changes made externally in Windows (~250ms)
            else if (nowMs - _lastVolumePollMs >= 250)
            {
                _lastVolumePollMs = nowMs;
                EmitSessions(forceRefresh: false, forceEmit: false);
            }

            float left = 0f;
            float right = 0f;
            bool hasReading = false;
            Dictionary<string, float>? appPeaks = null;

            lock (DeviceLock)
            {
                if (_device is not null)
                {
                    try
                    {
                        var meter = _device.AudioMeterInformation;
                        var peaks = meter.PeakValues;
                        if (peaks.Count >= 2)
                        {
                            left = Clamp01(peaks[0]);
                            right = Clamp01(peaks[1]);
                        }
                        else
                        {
                            var mono = Clamp01(meter.MasterPeakValue);
                            left = mono;
                            right = mono;
                        }
                        hasReading = true;
                    }
                    catch
                    {
                        // Ignore transient COM error during device switch.
                    }
                }

                if (SessionGroups.Count > 0)
                {
                    appPeaks = new Dictionary<string, float>(SessionGroups.Count);
                    foreach (var group in SessionGroups)
                    {
                        float maxPeak = 0f;
                        foreach (var entry in group.Sessions)
                        {
                            try
                            {
                                var p = Clamp01(entry.Control.AudioMeterInformation.MasterPeakValue);
                                if (p > maxPeak) maxPeak = p;
                            }
                            catch
                            {
                                // Ignore expired session.
                            }
                        }
                        appPeaks[group.Id] = maxPeak;
                    }
                    hasReading = true;
                }
            }

            if (hasReading)
            {
                WriteJson(new
                {
                    type = "meter",
                    left,
                    right,
                    apps = appPeaks
                });
            }

            // Emit real WASAPI loopback FFT + waveform <= 40 Hz only when visualizer capture is running
            if (_visualizer is { IsRunning: true } && nowMs - _lastVisualizerEmitMs >= 26)
            {
                _lastVisualizerEmitMs = nowMs;
                var frame = _visualizer.BuildFrame();
                if (frame is not null)
                {
                    WriteJson(new
                    {
                        type = "visualizer",
                        bands = frame.Bands,
                        waveform = frame.Waveform,
                        left = frame.Left,
                        right = frame.Right
                    });
                }
            }
        }
    }

    private static float Clamp01(double value)
    {
        if (double.IsNaN(value) || double.IsInfinity(value)) return 0f;
        return (float)Math.Max(0.0, Math.Min(1.0, value));
    }

    private static void Cleanup()
    {
        _visualizer?.Dispose();
        _visualizer = null;

        lock (DeviceLock)
        {
            DisposeSessionGroupsLocked();
            DisposeActiveEndpointsLocked();
            DetachCurrentDeviceLocked();

            if (_enumerator is not null && _notificationClient is not null)
            {
                try
                {
                    _enumerator.UnregisterEndpointNotificationCallback(_notificationClient);
                }
                catch
                {
                    // Ignore cleanup errors.
                }
            }

            try
            {
                _enumerator?.Dispose();
            }
            catch
            {
                // Ignore cleanup errors.
            }

            _enumerator = null;
        }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint desiredAccess, bool inheritHandle, int processId);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryFullProcessImageName(
        IntPtr hProcess,
        uint flags,
        StringBuilder exeName,
        ref uint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr hObject);

    private sealed class NotificationClient : IMMNotificationClient
    {
        private readonly Action<bool> _onEndpointEvent;

        public NotificationClient(Action<bool> onEndpointEvent)
        {
            _onEndpointEvent = onEndpointEvent;
        }

        public void OnDeviceStateChanged(string deviceId, DeviceState newState)
        {
            _onEndpointEvent(false);
        }

        public void OnDeviceAdded(string pwstrDeviceId)
        {
            _onEndpointEvent(false);
        }

        public void OnDeviceRemoved(string deviceId)
        {
            _onEndpointEvent(false);
        }

        public void OnDefaultDeviceChanged(DataFlow flow, Role role, string defaultDeviceId)
        {
            if (flow == DataFlow.Render && role == Role.Multimedia)
            {
                _onEndpointEvent(true);
            }
        }

        public void OnPropertyValueChanged(string pwstrDeviceId, PropertyKey key)
        {
        }
    }
}

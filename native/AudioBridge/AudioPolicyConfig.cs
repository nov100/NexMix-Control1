using System.Diagnostics;
using System.Runtime.InteropServices;
using NAudio.CoreAudioApi;

namespace NexMix.AudioBridge;

/// <summary>
/// Per-application audio output routing using the undocumented WinRT
/// Windows.Media.Internal.AudioPolicyConfig factory (EarTrumpet pattern),
/// implemented with ComInterfaceType.InterfaceIsIUnknown and manual HSTRING
/// pointers for full .NET 8 compatibility (no InterfaceIsIInspectable or
/// UnmanagedType.HString).
/// </summary>
internal static class AudioPolicyConfig
{
    private const string RuntimeClassName = "Windows.Media.Internal.AudioPolicyConfig";
    private const string SwdPrefix = @"\\?\SWD#MMDEVAPI#";
    private const string DevInterfaceRenderGuid = "{e6327cad-dcec-4949-ae8a-991e976a79d2}";
    private const uint RoInitMultithreaded = 1;
    private const int HResultNoInterface = unchecked((int)0x80004002);
    private const int HResultElementNotFound = unchecked((int)0x80070490);
    private const int HResultChangedMode = unchecked((int)0x80010106);

    private static readonly Guid IidDownlevel = new("2a59116d-6c4f-45e0-a74f-707e3fef9258");
    private static readonly Guid IidFor21H2 = new("ab3d4648-e242-459f-b02f-541c70306324");

    private static readonly object PolicyLock = new();
    private static bool _roInitialized;
    private static IAudioPolicyConfigFactoryDownlevel? _factoryDownlevel;
    private static IAudioPolicyConfigFactoryFor21H2? _factory21H2;

    // Windows 10 (build < 21390): 3 IUnknown (implicit) + 3 IInspectable + 19 AudioPolicyConfig slots
    [ComImport]
    [Guid("2a59116d-6c4f-45e0-a74f-707e3fef9258")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioPolicyConfigFactoryDownlevel
    {
        // IInspectable (3 slots)
        [PreserveSig] int GetIids(out uint iidCount, out IntPtr iids);
        [PreserveSig] int GetRuntimeClassName(out IntPtr className);
        [PreserveSig] int GetTrustLevel(out int trustLevel);

        // 19 AudioPolicyConfig slots preceding SetPersistedDefaultAudioEndpoint
        [PreserveSig] int Reserved01();
        [PreserveSig] int Reserved02();
        [PreserveSig] int Reserved03();
        [PreserveSig] int Reserved04();
        [PreserveSig] int Reserved05();
        [PreserveSig] int Reserved06();
        [PreserveSig] int Reserved07();
        [PreserveSig] int Reserved08();
        [PreserveSig] int Reserved09();
        [PreserveSig] int Reserved10();
        [PreserveSig] int Reserved11();
        [PreserveSig] int Reserved12();
        [PreserveSig] int Reserved13();
        [PreserveSig] int Reserved14();
        [PreserveSig] int Reserved15();
        [PreserveSig] int Reserved16();
        [PreserveSig] int Reserved17();
        [PreserveSig] int Reserved18();
        [PreserveSig] int Reserved19();

        // Slot 25..27
        [PreserveSig]
        int SetPersistedDefaultAudioEndpoint(uint processId, DataFlow flow, Role role, IntPtr deviceId);

        [PreserveSig]
        int GetPersistedDefaultAudioEndpoint(uint processId, DataFlow flow, Role role, out IntPtr deviceId);

        [PreserveSig]
        int ClearAllPersistedApplicationDefaultEndpoints();
    }

    // Windows 10/11 (build >= 21390): 3 IUnknown (implicit) + 3 IInspectable + 19 AudioPolicyConfig slots
    [ComImport]
    [Guid("ab3d4648-e242-459f-b02f-541c70306324")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioPolicyConfigFactoryFor21H2
    {
        // IInspectable (3 slots)
        [PreserveSig] int GetIids(out uint iidCount, out IntPtr iids);
        [PreserveSig] int GetRuntimeClassName(out IntPtr className);
        [PreserveSig] int GetTrustLevel(out int trustLevel);

        // 19 AudioPolicyConfig slots preceding SetPersistedDefaultAudioEndpoint
        [PreserveSig] int Reserved01();
        [PreserveSig] int Reserved02();
        [PreserveSig] int Reserved03();
        [PreserveSig] int Reserved04();
        [PreserveSig] int Reserved05();
        [PreserveSig] int Reserved06();
        [PreserveSig] int Reserved07();
        [PreserveSig] int Reserved08();
        [PreserveSig] int Reserved09();
        [PreserveSig] int Reserved10();
        [PreserveSig] int Reserved11();
        [PreserveSig] int Reserved12();
        [PreserveSig] int Reserved13();
        [PreserveSig] int Reserved14();
        [PreserveSig] int Reserved15();
        [PreserveSig] int Reserved16();
        [PreserveSig] int Reserved17();
        [PreserveSig] int Reserved18();
        [PreserveSig] int Reserved19();

        // Slot 25..27
        [PreserveSig]
        int SetPersistedDefaultAudioEndpoint(uint processId, DataFlow flow, Role role, IntPtr deviceId);

        [PreserveSig]
        int GetPersistedDefaultAudioEndpoint(uint processId, DataFlow flow, Role role, out IntPtr deviceId);

        [PreserveSig]
        int ClearAllPersistedApplicationDefaultEndpoints();
    }

    [DllImport("combase.dll", ExactSpelling = true, PreserveSig = true)]
    private static extern int RoInitialize(uint initType);

    [DllImport("combase.dll", ExactSpelling = true, PreserveSig = true)]
    private static extern int RoGetActivationFactory(IntPtr activatableClassId, ref Guid iid, out IntPtr factory);

    [DllImport("combase.dll", CharSet = CharSet.Unicode, ExactSpelling = true, PreserveSig = true)]
    private static extern int WindowsCreateString(string sourceString, uint length, out IntPtr hstring);

    [DllImport("combase.dll", ExactSpelling = true, PreserveSig = true)]
    private static extern int WindowsDeleteString(IntPtr hstring);

    [DllImport("combase.dll", ExactSpelling = true, PreserveSig = true)]
    private static extern IntPtr WindowsGetStringRawBuffer(IntPtr hstring, out uint length);

    private static void EnsureRoInitializedLocked()
    {
        if (_roInitialized) return;
        int hr = RoInitialize(RoInitMultithreaded);
        if (hr >= 0 || hr == HResultChangedMode)
        {
            _roInitialized = true;
        }
    }

    private static bool TryGetFactoryLocked(out string? errorMessage)
    {
        errorMessage = null;
        if (_factory21H2 is not null || _factoryDownlevel is not null)
        {
            return true;
        }

        EnsureRoInitializedLocked();

        IntPtr classHString = IntPtr.Zero;
        try
        {
            int hrCreate = WindowsCreateString(RuntimeClassName, (uint)RuntimeClassName.Length, out classHString);
            if (hrCreate < 0)
            {
                errorMessage = $"WindowsCreateString failed (0x{hrCreate:X8})";
                return false;
            }

            bool prefer21H2 = Environment.OSVersion.Version.Build >= 21390;
            Guid primaryIid = prefer21H2 ? IidFor21H2 : IidDownlevel;
            Guid fallbackIid = prefer21H2 ? IidDownlevel : IidFor21H2;

            IntPtr rawFactory = IntPtr.Zero;
            Guid usedIid = primaryIid;
            int hr = RoGetActivationFactory(classHString, ref primaryIid, out rawFactory);

            if (hr == HResultNoInterface)
            {
                rawFactory = IntPtr.Zero;
                usedIid = fallbackIid;
                hr = RoGetActivationFactory(classHString, ref fallbackIid, out rawFactory);
            }

            if (hr < 0 || rawFactory == IntPtr.Zero)
            {
                errorMessage = $"AudioPolicyConfig unavailable on this Windows build (build {Environment.OSVersion.Version.Build}, HRESULT 0x{hr:X8})";
                return false;
            }

            try
            {
                object obj = Marshal.GetObjectForIUnknown(rawFactory);
                if (usedIid == IidFor21H2)
                {
                    _factory21H2 = (IAudioPolicyConfigFactoryFor21H2)obj;
                }
                else
                {
                    _factoryDownlevel = (IAudioPolicyConfigFactoryDownlevel)obj;
                }
                return true;
            }
            catch (Exception ex)
            {
                errorMessage = $"AudioPolicyConfig interface cast failed: {ex.Message}";
                return false;
            }
            finally
            {
                Marshal.Release(rawFactory);
            }
        }
        finally
        {
            if (classHString != IntPtr.Zero)
            {
                WindowsDeleteString(classHString);
            }
        }
    }

    private static int CallSetLocked(uint pid, DataFlow flow, Role role, IntPtr hstring)
    {
        if (_factory21H2 is not null)
        {
            return _factory21H2.SetPersistedDefaultAudioEndpoint(pid, flow, role, hstring);
        }
        if (_factoryDownlevel is not null)
        {
            return _factoryDownlevel.SetPersistedDefaultAudioEndpoint(pid, flow, role, hstring);
        }
        return HResultNoInterface;
    }

    private static int CallGetLocked(uint pid, DataFlow flow, Role role, out IntPtr hstring)
    {
        if (_factory21H2 is not null)
        {
            return _factory21H2.GetPersistedDefaultAudioEndpoint(pid, flow, role, out hstring);
        }
        if (_factoryDownlevel is not null)
        {
            return _factoryDownlevel.GetPersistedDefaultAudioEndpoint(pid, flow, role, out hstring);
        }
        hstring = IntPtr.Zero;
        return HResultNoInterface;
    }

    private static int CallClearAllLocked()
    {
        if (_factory21H2 is not null)
        {
            return _factory21H2.ClearAllPersistedApplicationDefaultEndpoints();
        }
        if (_factoryDownlevel is not null)
        {
            return _factoryDownlevel.ClearAllPersistedApplicationDefaultEndpoints();
        }
        return HResultNoInterface;
    }

    private static string HStringToString(IntPtr hstring)
    {
        if (hstring == IntPtr.Zero) return string.Empty;
        IntPtr rawPtr = WindowsGetStringRawBuffer(hstring, out uint length);
        if (rawPtr == IntPtr.Zero || length == 0) return string.Empty;
        return Marshal.PtrToStringUni(rawPtr, (int)length) ?? string.Empty;
    }

    public static string ToPolicyDeviceId(string? endpointId)
    {
        if (string.IsNullOrWhiteSpace(endpointId)) return string.Empty;
        var trimmed = endpointId.Trim();
        if (trimmed.StartsWith(SwdPrefix, StringComparison.OrdinalIgnoreCase))
        {
            return trimmed;
        }
        return $"{SwdPrefix}{trimmed}#{DevInterfaceRenderGuid}";
    }

    public static string FromPolicyDeviceId(string? policyDeviceId)
    {
        if (string.IsNullOrWhiteSpace(policyDeviceId)) return string.Empty;
        var trimmed = policyDeviceId.Trim();
        if (trimmed.StartsWith(SwdPrefix, StringComparison.OrdinalIgnoreCase))
        {
            var rest = trimmed[SwdPrefix.Length..];
            var hashIndex = rest.IndexOf('#');
            return hashIndex > 0 ? rest[..hashIndex] : rest;
        }
        return trimmed;
    }

    private static bool IsProcessAlive(uint pid)
    {
        if (pid == 0) return false;
        try
        {
            using var proc = Process.GetProcessById((int)pid);
            return !proc.HasExited;
        }
        catch
        {
            return false;
        }
    }

    public static bool TryGetPersistedEndpointId(uint pid, Role role, out string endpointId, out int hresult)
    {
        endpointId = string.Empty;
        hresult = 0;

        if (pid == 0) return false;

        lock (PolicyLock)
        {
            if (!TryGetFactoryLocked(out _))
            {
                hresult = HResultNoInterface;
                return false;
            }

            IntPtr resultHString = IntPtr.Zero;
            try
            {
                hresult = CallGetLocked(pid, DataFlow.Render, role, out resultHString);
                if (hresult == HResultElementNotFound)
                {
                    endpointId = string.Empty;
                    return true;
                }
                if (hresult < 0)
                {
                    return false;
                }

                string raw = HStringToString(resultHString);
                endpointId = FromPolicyDeviceId(raw);
                return true;
            }
            catch
            {
                hresult = unchecked((int)0x80004005);
                return false;
            }
            finally
            {
                if (resultHString != IntPtr.Zero)
                {
                    WindowsDeleteString(resultHString);
                }
            }
        }
    }

    public static string GetPersistedEndpointForGroup(IEnumerable<uint> pids)
    {
        foreach (uint pid in pids)
        {
            if (pid == 0) continue;

            if (TryGetPersistedEndpointId(pid, Role.Multimedia, out string multimediaId, out _) &&
                !string.IsNullOrEmpty(multimediaId))
            {
                return multimediaId;
            }

            if (TryGetPersistedEndpointId(pid, Role.Console, out string consoleId, out _) &&
                !string.IsNullOrEmpty(consoleId))
            {
                return consoleId;
            }
        }

        return string.Empty;
    }

    public static bool SetAppOutputDevice(
        IReadOnlyCollection<uint> pids,
        string? targetEndpointId,
        out string? errorMessage)
    {
        errorMessage = null;

        var normalizedTarget = string.IsNullOrWhiteSpace(targetEndpointId)
            ? string.Empty
            : targetEndpointId.Trim();
        var policyId = ToPolicyDeviceId(normalizedTarget);

        var alivePids = pids.Where(IsProcessAlive).Distinct().ToList();
        if (alivePids.Count == 0)
        {
            errorMessage = "ไม่พบโปรเซสของโปรแกรมที่กำลังทำงานอยู่";
            return false;
        }

        Role[] roles = { Role.Console, Role.Multimedia };

        lock (PolicyLock)
        {
            if (!TryGetFactoryLocked(out string? factoryError))
            {
                errorMessage = factoryError ?? "ไม่สามารถเรียกใช้งาน AudioPolicyConfig ได้";
                return false;
            }

            IntPtr deviceHString = IntPtr.Zero;
            try
            {
                if (policyId.Length > 0)
                {
                    int hrCreate = WindowsCreateString(policyId, (uint)policyId.Length, out deviceHString);
                    if (hrCreate < 0)
                    {
                        errorMessage = $"ไม่สามารถสร้างค่าอุปกรณ์เสียงได้ (HRESULT 0x{hrCreate:X8})";
                        return false;
                    }
                }

                int successCount = 0;
                var failures = new List<string>();

                foreach (uint pid in alivePids)
                {
                    foreach (Role role in roles)
                    {
                        int hrSet = CallSetLocked(pid, DataFlow.Render, role, deviceHString);
                        if (hrSet < 0)
                        {
                            if (!IsProcessAlive(pid)) continue;
                            failures.Add($"PID {pid} ({role}): Set failed HRESULT 0x{hrSet:X8}");
                            continue;
                        }

                        // Read back to confirm the persisted endpoint really took effect
                        IntPtr verifyHString = IntPtr.Zero;
                        try
                        {
                            int hrGet = CallGetLocked(pid, DataFlow.Render, role, out verifyHString);
                            if (hrGet == HResultElementNotFound && normalizedTarget.Length == 0)
                            {
                                successCount++;
                                continue;
                            }

                            if (hrGet < 0)
                            {
                                if (!IsProcessAlive(pid)) continue;
                                failures.Add($"PID {pid} ({role}): Verify failed HRESULT 0x{hrGet:X8}");
                                continue;
                            }

                            string actualRaw = HStringToString(verifyHString);
                            string actualId = FromPolicyDeviceId(actualRaw);

                            if (!string.Equals(actualId, normalizedTarget, StringComparison.OrdinalIgnoreCase))
                            {
                                failures.Add($"PID {pid} ({role}): ค่าที่อ่านกลับไม่ตรงกับอุปกรณ์ที่เลือก");
                                continue;
                            }

                            successCount++;
                        }
                        finally
                        {
                            if (verifyHString != IntPtr.Zero)
                            {
                                WindowsDeleteString(verifyHString);
                            }
                        }
                    }
                }

                if (failures.Count > 0)
                {
                    errorMessage = $"สลับอุปกรณ์เสียงออกไม่สำเร็จ ({failures[0]})";
                    return false;
                }

                if (successCount == 0)
                {
                    errorMessage = "ไม่สามารถสลับอุปกรณ์เสียงออกได้ โปรแกรมอาจปิดไปแล้ว";
                    return false;
                }

                return true;
            }
            catch (Exception ex)
            {
                errorMessage = $"เกิดข้อผิดพลาดขณะสลับอุปกรณ์เสียงออก: {ex.Message}";
                return false;
            }
            finally
            {
                if (deviceHString != IntPtr.Zero)
                {
                    WindowsDeleteString(deviceHString);
                }
            }
        }
    }

    public static bool ClearAll(out string? errorMessage)
    {
        errorMessage = null;

        lock (PolicyLock)
        {
            if (!TryGetFactoryLocked(out string? factoryError))
            {
                errorMessage = factoryError ?? "ไม่สามารถเรียกใช้งาน AudioPolicyConfig ได้";
                return false;
            }

            try
            {
                int hr = CallClearAllLocked();
                if (hr < 0)
                {
                    errorMessage = $"คืนค่าอุปกรณ์เสียงเริ่มต้นทั้งหมดไม่สำเร็จ (HRESULT 0x{hr:X8})";
                    return false;
                }
                return true;
            }
            catch (Exception ex)
            {
                errorMessage = $"เกิดข้อผิดพลาดขณะคืนค่าอุปกรณ์เสียงเริ่มต้น: {ex.Message}";
                return false;
            }
        }
    }
}

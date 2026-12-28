using NAudio.CoreAudioApi;
using NAudio.Dsp;
using NAudio.Wave;

namespace NexMix.AudioBridge;

/// <summary>
/// Real-time WASAPI loopback capture + 2048-point Hann-windowed FFT analyzer
/// producing 64 log-spaced bands (40 Hz - 16 kHz), a 128-point waveform, and
/// real L/R peak levels strictly from live Windows playback audio.
/// Audio is never written to disk.
/// </summary>
internal sealed class VisualizerEngine : IDisposable
{
    private const int FftSize = 2048;
    private const int FftExponent = 11; // 2^11 = 2048
    private const int BandCount = 64;
    private const int WaveformPoints = 128;
    private const double MinFreqHz = 40.0;
    private const double MaxFreqHz = 16000.0;
    private const double SilenceTimeoutMs = 90.0;

    private readonly object _sync = new();
    private readonly Action<bool, string, string?> _onStatus;

    private WasapiLoopbackCapture? _capture;
    private bool _running;
    private bool _stoppingIntentionally;
    private string _deviceId = string.Empty;
    private string _deviceName = string.Empty;
    private int _sampleRate = 48000;

    private readonly float[] _ringBuffer = new float[FftSize];
    private int _ringWritePos;
    private readonly float[] _hannWindow = new float[FftSize];
    private readonly Complex[] _fftBuffer = new Complex[FftSize];
    private readonly float[] _waveformBuffer = new float[WaveformPoints];
    private readonly float[] _rawBands = new float[BandCount];
    private readonly float[] _emptyBands = new float[BandCount];
    private readonly float[] _emptyWaveform = new float[WaveformPoints];

    private float _latestLeft;
    private float _latestRight;
    private long _lastDataTickMs;

    public VisualizerEngine(Action<bool, string, string?> onStatus)
    {
        _onStatus = onStatus;
        for (int i = 0; i < FftSize; i++)
        {
            _hannWindow[i] = (float)FastFourierTransform.HannWindow(i, FftSize);
        }
    }

    public bool IsRunning
    {
        get
        {
            lock (_sync)
            {
                return _running;
            }
        }
    }

    public string CurrentDeviceId
    {
        get
        {
            lock (_sync)
            {
                return _deviceId;
            }
        }
    }

    public bool Start(MMDevice? device, string deviceName)
    {
        WasapiLoopbackCapture? oldCapture;
        lock (_sync)
        {
            oldCapture = DetachCaptureLocked(emitStatus: false, out _);
        }
        DisposeCaptureSafe(oldCapture);

        if (device is null)
        {
            _onStatus(false, deviceName, "ไม่พบอุปกรณ์เสียงขาออกที่ใช้งานได้");
            return false;
        }

        string startedName;
        try
        {
            var capture = new WasapiLoopbackCapture(device);
            var resolvedName = string.IsNullOrWhiteSpace(deviceName)
                ? (device.FriendlyName ?? "Playback Device")
                : deviceName;

            lock (_sync)
            {
                _sampleRate = capture.WaveFormat.SampleRate > 0 ? capture.WaveFormat.SampleRate : 48000;
                _deviceId = device.ID ?? string.Empty;
                _deviceName = resolvedName;
                _stoppingIntentionally = false;
                ResetBuffersLocked();

                capture.DataAvailable += OnDataAvailable;
                capture.RecordingStopped += OnRecordingStopped;

                _capture = capture;
                _running = true;
                startedName = _deviceName;
            }

            capture.StartRecording();
            _onStatus(true, startedName, null);
            return true;
        }
        catch (Exception ex)
        {
            WasapiLoopbackCapture? failed;
            lock (_sync)
            {
                _running = false;
                failed = DetachCaptureLocked(emitStatus: false, out _);
            }
            DisposeCaptureSafe(failed);
            _onStatus(false, deviceName, $"ไม่สามารถจับเสียงจากอุปกรณ์ได้: {ex.Message}");
            return false;
        }
    }

    public void Stop()
    {
        WasapiLoopbackCapture? oldCapture;
        bool hadCapture;
        string prevName;
        lock (_sync)
        {
            oldCapture = DetachCaptureLocked(emitStatus: true, out var info);
            hadCapture = info.hadCapture;
            prevName = info.prevName;
        }
        DisposeCaptureSafe(oldCapture);

        if (hadCapture)
        {
            _onStatus(false, prevName, null);
        }
    }

    private WasapiLoopbackCapture? DetachCaptureLocked(bool emitStatus, out (bool hadCapture, string prevName) info)
    {
        var prevName = _deviceName;
        var hadCapture = _capture is not null || _running;
        _stoppingIntentionally = true;
        _running = false;
        ResetBuffersLocked();

        var cap = _capture;
        _capture = null;
        if (cap is not null)
        {
            try
            {
                cap.DataAvailable -= OnDataAvailable;
                cap.RecordingStopped -= OnRecordingStopped;
            }
            catch
            {
                // Ignore detach errors.
            }
        }

        info = (emitStatus && hadCapture, prevName);
        return cap;
    }

    private static void DisposeCaptureSafe(WasapiLoopbackCapture? cap)
    {
        if (cap is null) return;
        try
        {
            if (cap.CaptureState != CaptureState.Stopped)
            {
                cap.StopRecording();
            }
        }
        catch
        {
            // Device may already be removed.
        }

        try
        {
            cap.Dispose();
        }
        catch
        {
            // Ignore disposal errors.
        }
    }

    private void ResetBuffersLocked()
    {
        Array.Clear(_ringBuffer, 0, _ringBuffer.Length);
        Array.Clear(_waveformBuffer, 0, _waveformBuffer.Length);
        Array.Clear(_rawBands, 0, _rawBands.Length);
        _ringWritePos = 0;
        _latestLeft = 0f;
        _latestRight = 0f;
        _lastDataTickMs = 0;
    }

    private void OnDataAvailable(object? sender, WaveInEventArgs e)
    {
        if (e.BytesRecorded <= 0) return;

        lock (_sync)
        {
            if (!_running || _capture is null) return;

            var format = _capture.WaveFormat;
            int channels = Math.Max(1, format.Channels);
            int bytesPerSample = format.BitsPerSample / 8;
            if (bytesPerSample <= 0) return;

            int frameBytes = bytesPerSample * channels;
            int frameCount = e.BytesRecorded / frameBytes;
            if (frameCount <= 0) return;

            bool isFloat = format.Encoding == WaveFormatEncoding.IeeeFloat && bytesPerSample == 4;
            bool isPcm16 = format.Encoding == WaveFormatEncoding.Pcm && bytesPerSample == 2;
            if (!isFloat && !isPcm16) return;

            float peakL = 0f;
            float peakR = 0f;

            for (int f = 0; f < frameCount; f++)
            {
                int baseOffset = f * frameBytes;
                float sampleL = ReadSample(e.Buffer, baseOffset, isFloat);
                float sampleR = channels >= 2
                    ? ReadSample(e.Buffer, baseOffset + bytesPerSample, isFloat)
                    : sampleL;

                float absL = Math.Abs(sampleL);
                float absR = Math.Abs(sampleR);
                if (absL > peakL) peakL = absL;
                if (absR > peakR) peakR = absR;

                float mono = 0.5f * (sampleL + sampleR);
                if (channels > 2)
                {
                    float sum = sampleL + sampleR;
                    for (int ch = 2; ch < channels; ch++)
                    {
                        sum += ReadSample(e.Buffer, baseOffset + (ch * bytesPerSample), isFloat);
                    }
                    mono = sum / channels;
                }

                _ringBuffer[_ringWritePos] = mono;
                _ringWritePos++;
                if (_ringWritePos >= FftSize) _ringWritePos = 0;
            }

            _latestLeft = Clamp01(peakL);
            _latestRight = Clamp01(peakR);
            _lastDataTickMs = Environment.TickCount64;
        }
    }

    private void OnRecordingStopped(object? sender, StoppedEventArgs e)
    {
        WasapiLoopbackCapture? stoppedCap = null;
        bool shouldReportError = false;
        string devName = string.Empty;
        string? errorMsg = null;

        lock (_sync)
        {
            if (_stoppingIntentionally) return;
            if (_capture is null && !_running) return;

            _running = false;
            devName = _deviceName;
            ResetBuffersLocked();
            stoppedCap = DetachCaptureLocked(emitStatus: false, out _);
            _stoppingIntentionally = false;

            shouldReportError = true;
            errorMsg = e.Exception is not null
                ? $"การจับเสียงหยุดทำงาน: {e.Exception.Message}"
                : "การจับเสียงหยุดลงเนื่องจากอุปกรณ์เสียงเปลี่ยนหรือถูกถอด";
        }

        DisposeCaptureSafe(stoppedCap);

        if (shouldReportError)
        {
            _onStatus(false, devName, errorMsg);
        }
    }

    private static float ReadSample(byte[] buffer, int offset, bool isFloat)
    {
        if (isFloat)
        {
            float v = BitConverter.ToSingle(buffer, offset);
            return float.IsNaN(v) || float.IsInfinity(v) ? 0f : v;
        }
        return BitConverter.ToInt16(buffer, offset) / 32768f;
    }

    public VisualizerFrame? BuildFrame()
    {
        lock (_sync)
        {
            if (!_running) return null;

            long nowMs = Environment.TickCount64;
            bool isSilent = _lastDataTickMs == 0 || (nowMs - _lastDataTickMs) > SilenceTimeoutMs;

            if (isSilent)
            {
                _latestLeft = 0f;
                _latestRight = 0f;
                return new VisualizerFrame(_emptyBands, _emptyWaveform, 0f, 0f);
            }

            // Fill FFT input with Hann-windowed samples in chronological order
            int readPos = _ringWritePos;
            for (int i = 0; i < FftSize; i++)
            {
                float sample = _ringBuffer[readPos] * _hannWindow[i];
                _fftBuffer[i].X = sample;
                _fftBuffer[i].Y = 0f;
                readPos++;
                if (readPos >= FftSize) readPos = 0;
            }

            FastFourierTransform.FFT(true, FftExponent, _fftBuffer);

            int halfBins = FftSize / 2;
            double nyquist = _sampleRate * 0.5;
            double effectiveMax = Math.Min(MaxFreqHz, nyquist);
            double effectiveMin = Math.Min(MinFreqHz, effectiveMax * 0.25);
            double logRatio = effectiveMax / effectiveMin;
            double freqPerBin = (double)_sampleRate / FftSize;
            const double normScale = 4.0 / FftSize; // 2/N amplitude * ~2.0 Hann coherent gain

            for (int b = 0; b < BandCount; b++)
            {
                double fLow = effectiveMin * Math.Pow(logRatio, (double)b / BandCount);
                double fHigh = effectiveMin * Math.Pow(logRatio, (double)(b + 1) / BandCount);

                double dLow = fLow / freqPerBin;
                double dHigh = fHigh / freqPerBin;

                int iLow = Math.Clamp((int)Math.Floor(dLow), 1, halfBins - 1);
                int iHigh = Math.Clamp((int)Math.Ceiling(dHigh), iLow, halfBins - 1);

                double mag;
                if (iHigh <= iLow)
                {
                    mag = BinMagnitude(iLow);
                }
                else if (dHigh - dLow < 1.2)
                {
                    // Interpolate cleanly at low frequencies where bins are coarser than bands
                    double centerBin = Math.Clamp(0.5 * (dLow + dHigh), 1, halfBins - 2);
                    int bin0 = (int)Math.Floor(centerBin);
                    double frac = centerBin - bin0;
                    mag = BinMagnitude(bin0) * (1.0 - frac) + BinMagnitude(bin0 + 1) * frac;
                }
                else
                {
                    double maxMag = 0.0;
                    for (int k = iLow; k <= iHigh; k++)
                    {
                        double m = BinMagnitude(k);
                        if (m > maxMag) maxMag = m;
                    }
                    mag = maxMag;
                }

                double scaled = mag * normScale;
                double db = 20.0 * Math.Log10(scaled + 1e-6);

                // Gentle perceptual high-frequency tilt (+0 dB at 40 Hz -> +6 dB at 16 kHz)
                double tiltDb = ((double)b / (BandCount - 1)) * 6.0;
                double normalized = (db + tiltDb + 68.0) / 62.0; // -68 dB floor .. -6 dB full scale
                _rawBands[b] = (float)Math.Round(Clamp01(normalized), 3);
            }

            // Extract 128 chronological waveform samples from the most recent window
            int waveWindow = Math.Min(FftSize, 1024);
            int waveStart = (_ringWritePos - waveWindow + FftSize) % FftSize;
            double waveStep = (double)waveWindow / WaveformPoints;
            for (int w = 0; w < WaveformPoints; w++)
            {
                int idx = (waveStart + (int)(w * waveStep)) % FftSize;
                float val = Math.Clamp(_ringBuffer[idx], -1f, 1f);
                _waveformBuffer[w] = (float)Math.Round(val, 3);
            }

            // Return fresh copies so serialization cannot race with next callback
            var bandsOut = new float[BandCount];
            var waveOut = new float[WaveformPoints];
            Array.Copy(_rawBands, bandsOut, BandCount);
            Array.Copy(_waveformBuffer, waveOut, WaveformPoints);

            float outL = (float)Math.Round(_latestLeft, 3);
            float outR = (float)Math.Round(_latestRight, 3);

            return new VisualizerFrame(bandsOut, waveOut, outL, outR);
        }
    }

    private double BinMagnitude(int binIndex)
    {
        float x = _fftBuffer[binIndex].X;
        float y = _fftBuffer[binIndex].Y;
        return Math.Sqrt((x * x) + (y * y));
    }

    private static float Clamp01(double value)
    {
        if (double.IsNaN(value) || double.IsInfinity(value)) return 0f;
        return (float)Math.Max(0.0, Math.Min(1.0, value));
    }

    public void Dispose()
    {
        WasapiLoopbackCapture? oldCapture;
        lock (_sync)
        {
            oldCapture = DetachCaptureLocked(emitStatus: false, out _);
        }
        DisposeCaptureSafe(oldCapture);
    }
}

internal sealed record VisualizerFrame(
    float[] Bands,
    float[] Waveform,
    float Left,
    float Right);
